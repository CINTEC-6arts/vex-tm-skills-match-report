import {
    getNextCaptureDelayMs,
    MIN_AUTO_CAPTURE_INTERVAL_MS,
} from "#src/auto-capture-scheduler";
import { getLatestMatchRecord } from "#src/latest-match-record";
import { OcrWorkerClient } from "#src/ocr-worker-client";
import { SkillsMatchAccumulator } from "#src/record-accumulator";
import {
    formatLocalDateTime as formatLocalDateTimeValue,
    formatZonedDateTime,
    formatZonedTime,
} from "#src/date-time-format";
import { Division, parseSkillsMatchRows, SkillsList } from "#src/table-parser";
import type { SkillsMatchRecord } from "#src/table-parser";
import {
    sortByColumn,
    type SortDirection,
    type SortableColumn,
} from "#src/table-sorting";
import {
    MAX_MATCHES_PER_LIST,
    MAX_TOTAL_MATCHES,
    summarizeTeamMatches,
} from "#src/team-match-summary";
import { identifyActiveSkillsList } from "#src/tab-detection";

interface WindowDisplayMediaOptions extends DisplayMediaStreamOptions {
    video: MediaTrackConstraints & {
        displaySurface?: "window" | "browser" | "monitor";
        cursor?: "always" | "motion" | "never";
    };
}

interface CropRectangle {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface TabSamplePoint {
    x: number;
    y: number;
}

type SelectionMode = "table" | "autonomousPixel" | "drivingPixel";
type ResultsViewMode = "records" | "teams";

interface TableSortState {
    columnIndex: number;
    direction: SortDirection;
}

interface TableColumn<T> extends SortableColumn<T> {
    getDisplayValue: (row: T) => string;
    alignRight?: boolean;
}

interface ActiveCapture {
    stream: MediaStream;
    video: HTMLVideoElement;
    videoTrack: MediaStreamTrack | undefined;
}

interface OcrCapture {
    canvas: HTMLCanvasElement;
    capturedAt: Date;
    skillsList: SkillsList | null;
    startedAt: number;
}

function getRequiredElement<T extends HTMLElement>(id: string): T {
    const element = document.getElementById(id);
    if (!(element instanceof HTMLElement)) {
        throw new Error(`Required page element #${id} was not found.`);
    }
    return element as T;
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function waitForVideoFrame(video: HTMLVideoElement): Promise<void> {
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
        const cleanup = (): void => {
            window.clearTimeout(timeoutId);
            video.removeEventListener("loadeddata", onLoadedData);
            video.removeEventListener("error", onError);
        };
        const onLoadedData = (): void => {
            cleanup();
            resolve();
        };
        const onError = (): void => {
            cleanup();
            reject(new Error("The shared screen did not provide a video frame."));
        };
        const timeoutId = window.setTimeout(() => {
            cleanup();
            reject(new Error("Timed out waiting for the first shared-screen frame."));
        }, 5000);

        video.addEventListener("loadeddata", onLoadedData);
        video.addEventListener("error", onError);
    });
}

function getCanvasContext(
    canvas: HTMLCanvasElement,
    options?: CanvasRenderingContext2DSettings
): CanvasRenderingContext2D {
    const context = canvas.getContext("2d", options);
    if (!context) {
        throw new Error("The browser could not initialise the screenshot canvases.");
    }
    return context;
}

const toggleButton = getRequiredElement<HTMLButtonElement>("toggleBtn");
const captureButton = getRequiredElement<HTMLButtonElement>("captureBtn");
const resetCropButton = getRequiredElement<HTMLButtonElement>("resetCropBtn");
const tableCropModeButton = getRequiredElement<HTMLButtonElement>("tableCropModeBtn");
const autonomousPixelModeButton =
    getRequiredElement<HTMLButtonElement>("autonomousPixelModeBtn");
const drivingPixelModeButton = getRequiredElement<HTMLButtonElement>("drivingPixelModeBtn");
const autoOcrButton = getRequiredElement<HTMLButtonElement>("autoOcrBtn");
const clearDataButton = getRequiredElement<HTMLButtonElement>("clearDataBtn");
const screenshotCanvas = getRequiredElement<HTMLCanvasElement>("screenshotCanvas");
const cropOverlay = getRequiredElement<HTMLCanvasElement>("cropOverlay");
const pixelMagnifier = getRequiredElement<HTMLDivElement>("pixelMagnifier");
const pixelMagnifierCanvas =
    getRequiredElement<HTMLCanvasElement>("pixelMagnifierCanvas");
const pixelMagnifierReadout =
    getRequiredElement<HTMLSpanElement>("pixelMagnifierReadout");
const previewArea = getRequiredElement<HTMLDivElement>("previewArea");
const emptyState = getRequiredElement<HTMLDivElement>("emptyState");
const statusMessage = getRequiredElement<HTMLParagraphElement>("status");
const imageDimensions = getRequiredElement<HTMLSpanElement>("imageDimensions");
const cropDimensions = getRequiredElement<HTMLSpanElement>("cropDimensions");
const cropInstructions = getRequiredElement<HTMLParagraphElement>("cropInstructions");
const tabDetectionStatus = getRequiredElement<HTMLParagraphElement>("tabDetectionStatus");
const lastCaptureTime = getRequiredElement<HTMLParagraphElement>("lastCaptureTime");
const parseSummary = getRequiredElement<HTMLParagraphElement>("parseSummary");
const autoLastMatchTime =
    getRequiredElement<HTMLSpanElement>("autoLastMatchTime");
const drivingLastMatchTime =
    getRequiredElement<HTMLSpanElement>("drivingLastMatchTime");
const autoLastActiveTime =
    getRequiredElement<HTMLSpanElement>("autoLastActiveTime");
const drivingLastActiveTime =
    getRequiredElement<HTMLSpanElement>("drivingLastActiveTime");
const matchRecordsTable = {
    body: getRequiredElement<HTMLTableSectionElement>("matchRecordsTableBody"),
    head: getRequiredElement<HTMLTableSectionElement>("matchRecordsTableHead"),
    caption: getRequiredElement<HTMLTableCaptionElement>("matchRecordsTableCaption"),
};
const teamSummaryTable = {
    body: getRequiredElement<HTMLTableSectionElement>("teamSummaryTableBody"),
    head: getRequiredElement<HTMLTableSectionElement>("teamSummaryTableHead"),
    caption: getRequiredElement<HTMLTableCaptionElement>("teamSummaryTableCaption"),
};
const matchRecordsFootnote =
    getRequiredElement<HTMLParagraphElement>("matchRecordsFootnote");
const teamSummaryFootnote =
    getRequiredElement<HTMLParagraphElement>("teamSummaryFootnote");
const screenshotContext = getCanvasContext(screenshotCanvas, {
    willReadFrequently: true,
});
const overlayContext = getCanvasContext(cropOverlay);
const pixelMagnifierContext = getCanvasContext(pixelMagnifierCanvas);
const skillsMatchAccumulator = new SkillsMatchAccumulator();

let activeCapture: ActiveCapture | null = null;
const tableSortStates: Record<ResultsViewMode, TableSortState> = {
    records: { columnIndex: 0, direction: "ascending" },
    teams: { columnIndex: 0, direction: "ascending" },
};
let selectedCrop: CropRectangle | null = null;
let selectedTabPixels: Record<SkillsList, TabSamplePoint | null> = {
    [SkillsList.Autonomous]: null,
    [SkillsList.Driving]: null,
};
let selectionMode: SelectionMode = "table";
let dragStart: { x: number; y: number } | null = null;
const ocrWorkerClient = new OcrWorkerClient();
let isStartingCapture = false;
let isAutoCaptureRunning = false;
let autoCaptureTimeout: number | null = null;
let lastOcrDurationMs = MIN_AUTO_CAPTURE_INTERVAL_MS;
let latestUnparsedLines: string[] = [];
let screenshotCapturedAt: Date | null = null;
let lastActiveCaptureAt: Record<SkillsList, Date | null> = {
    [SkillsList.Autonomous]: null,
    [SkillsList.Driving]: null,
};

function setStatus(message: string): void {
    statusMessage.textContent = message;
}

function updateAutoOcrButtonLabel(): void {
    const intervalSeconds = (
        Math.max(MIN_AUTO_CAPTURE_INTERVAL_MS, lastOcrDurationMs) / 1000
    ).toFixed(1);
    const action = isAutoCaptureRunning
        ? "Stop auto OCR"
        : "Start adaptive auto OCR";
    autoOcrButton.textContent = `${action} · ${intervalSeconds} s`;
}

function updateOcrIntervalDisplay(ocrDurationMs: number | null): void {
    updateAutoOcrButtonLabel();
    if (ocrDurationMs === null) {
        return;
    }

    const targetIntervalMs = Math.max(
        MIN_AUTO_CAPTURE_INTERVAL_MS,
        ocrDurationMs
    );
}

function formatLocalDateTime(date: Date | null): string {
    if (!date) return "Not detected yet";
    return formatLocalDateTimeValue(date);
}

function formatMatchRecordTime(record: SkillsMatchRecord | null): string {
    if (!record) return "None yet";
    const time = record.timestamp
        ? formatZonedDateTime(record.timestamp)
        : "Time not recognised";
    return `ID ${record.id} · ${time}`;
}

function renderMatchActivity(records: readonly SkillsMatchRecord[]): void {
    autoLastMatchTime.textContent = formatMatchRecordTime(
        getLatestMatchRecord(records, SkillsList.Autonomous)
    );
    drivingLastMatchTime.textContent = formatMatchRecordTime(
        getLatestMatchRecord(records, SkillsList.Driving)
    );
    autoLastActiveTime.textContent = formatLocalDateTime(
        lastActiveCaptureAt[SkillsList.Autonomous]
    );
    drivingLastActiveTime.textContent = formatLocalDateTime(
        lastActiveCaptureAt[SkillsList.Driving]
    );
}

function recordActiveTabObservation(
    skillsList: SkillsList,
    capturedAt: Date
): void {
    lastActiveCaptureAt[skillsList] = capturedAt;
    renderMatchActivity(skillsMatchAccumulator.getRows());
}

function showOcrTableMessage(
    table: typeof matchRecordsTable,
    message: string
): void {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.className = "table-empty";
    cell.colSpan = table.head.rows[0]?.cells.length ?? 6;
    cell.textContent = message;
    row.append(cell);
    table.body.replaceChildren(row);
}

function setSortableOcrTableHeaders<T>(
    table: typeof matchRecordsTable,
    columns: readonly TableColumn<T>[],
    caption: string,
    mode: ResultsViewMode
): TableSortState {
    const row = document.createElement("tr");
    const sortState = tableSortStates[mode];
    for (const [index, column] of columns.entries()) {
        const cell = document.createElement("th");
        cell.scope = "col";
        cell.setAttribute(
            "aria-sort",
            sortState.columnIndex === index ? sortState.direction : "none"
        );
        if (column.alignRight) cell.className = "numeric-cell";

        const button = document.createElement("button");
        button.type = "button";
        button.className = "table-sort-button";
        const isSorted = sortState.columnIndex === index;
        const label = document.createElement("span");
        label.textContent = column.label;
        const indicator = document.createElement("span");
        indicator.className = "table-sort-indicator";
        indicator.setAttribute("aria-hidden", "true");
        indicator.textContent = isSorted
            ? sortState.direction === "ascending"
                ? "↑"
                : "↓"
            : "";
        button.setAttribute(
            "aria-label",
            isSorted
                ? `Sort by ${column.label}; currently ${sortState.direction}. Activate to reverse the order.`
                : `Sort by ${column.label} in ascending order.`
        );
        button.append(label, indicator);
        button.addEventListener("click", () => {
            const currentState = tableSortStates[mode];
            if (currentState.columnIndex === index) {
                currentState.direction =
                    currentState.direction === "ascending"
                        ? "descending"
                        : "ascending";
            } else {
                currentState.columnIndex = index;
                currentState.direction = "ascending";
            }
            renderResultTables(
                skillsMatchAccumulator.getRows(),
                latestUnparsedLines
            );
        });
        cell.append(button);
        row.append(cell);
    }
    table.head.replaceChildren(row);
    table.caption.textContent = caption;
    return sortState;
}

function renderTeamSummaryTable(records: readonly SkillsMatchRecord[]): void {
    teamSummaryTable.body.replaceChildren();
    const columns: TableColumn<ReturnType<typeof summarizeTeamMatches>[number]>[] = [
        {
            label: "Team Code",
            getValue: (summary) => summary.teamCode,
            getDisplayValue: (summary) => summary.teamCode,
        },
        {
            label: "Autonomous",
            getValue: (summary) => summary.autonomousPlayed,
            getDisplayValue: (summary) =>
                `${summary.autonomousPlayed}/${MAX_MATCHES_PER_LIST}`,
        },
        {
            label: "Driving",
            getValue: (summary) => summary.drivingPlayed,
            getDisplayValue: (summary) =>
                `${summary.drivingPlayed}/${MAX_MATCHES_PER_LIST}`,
        },
        {
            label: "Total",
            getValue: (summary) => summary.totalPlayed,
            getDisplayValue: (summary) =>
                `${summary.totalPlayed}/${MAX_TOTAL_MATCHES}`,
        },
    ];
    const sortState = setSortableOcrTableHeaders(
        teamSummaryTable,
        columns,
        "Autonomous and driving match counts by team",
        "teams"
    );
    teamSummaryFootnote.textContent =
        "Each team can play up to 3 matches per list (6 total). Counts use classified matches only; unclassified matches are excluded.";

    const summaries = summarizeTeamMatches(records);
    const sortedSummaries = sortByColumn(
        summaries,
        columns[sortState.columnIndex].getValue,
        sortState.direction
    );
    for (const summary of sortedSummaries) {
        const row = document.createElement("tr");
        for (const column of columns) {
            const cell = document.createElement("td");
            cell.textContent = column.getDisplayValue(summary);
            if (column.alignRight) cell.className = "numeric-cell";
            row.append(cell);
        }
        teamSummaryTable.body.append(row);
    }

    if (summaries.length === 0) {
        showOcrTableMessage(
            teamSummaryTable,
            "No team matches have been recognised yet."
        );
    }
}

function renderMatchRecordsTable(
    records: readonly SkillsMatchRecord[],
    unparsedLines: readonly string[]
): void {
    matchRecordsTable.body.replaceChildren();
    const columns: TableColumn<SkillsMatchRecord>[] = [
        {
            label: "ID",
            getValue: (record) => record.id,
            getDisplayValue: (record) => String(record.id),
            alignRight: true,
        },
        {
            label: "Time",
            getValue: (record) => record.timestamp?.epochMilliseconds ?? null,
            getDisplayValue: (record) =>
                record.timestamp
                    ? formatZonedTime(record.timestamp)
                    : "Time not recognised",
        },
        {
            label: "Team Code",
            getValue: (record) => record.teamCode,
            getDisplayValue: (record) => record.teamCode,
        },
        {
            label: "Score",
            getValue: (record) => record.score,
            getDisplayValue: (record) => record.score?.toString() ?? "—",
            alignRight: true,
        },
        {
            label: "Division",
            getValue: (record) => record.division,
            getDisplayValue: (record) =>
                record.division === Division.ES
                    ? "ES"
                    : record.division === Division.MS
                        ? "MS"
                        : "—",
        },
        {
            label: "Match Type",
            getValue: (record) => record.skillsList,
            getDisplayValue: (record) => record.skillsList ?? "—",
        },
    ];
    const sortState = setSortableOcrTableHeaders(
        matchRecordsTable,
        columns,
        "Unique skills match rows accumulated from automatic captures",
        "records"
    );
    matchRecordsFootnote.textContent =
        "Include the table headers in your crop for clearer results.";

    const sortedRecords = sortByColumn(
        records,
        columns[sortState.columnIndex].getValue,
        sortState.direction
    );
    for (const record of sortedRecords) {
        const row = document.createElement("tr");
        for (const column of columns) {
            const cell = document.createElement("td");
            cell.textContent = column.getDisplayValue(record);
            if (column.alignRight) cell.className = "numeric-cell";
            row.append(cell);
        }
        matchRecordsTable.body.append(row);
    }

    for (const line of new Set(unparsedLines)) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.className = "unparsed-line";
        cell.colSpan = columns.length;
        cell.textContent = `Unparsed OCR line: ${line}`;
        row.append(cell);
        matchRecordsTable.body.append(row);
    }

    if (records.length === 0 && unparsedLines.length === 0) {
        showOcrTableMessage(
            matchRecordsTable,
            "No table rows have been recognised yet."
        );
    }
}

function renderResultTables(
    records: readonly SkillsMatchRecord[],
    unparsedLines: readonly string[]
): void {
    renderTeamSummaryTable(records);
    renderMatchRecordsTable(records, unparsedLines);
}

function updateCropControls(): void {
    const hasScreenshot = previewArea.dataset.empty === "false";
    const hasBothTabPixels =
        selectedTabPixels[SkillsList.Autonomous] !== null &&
        selectedTabPixels[SkillsList.Driving] !== null;
    autoOcrButton.disabled =
        !isAutoCaptureRunning &&
        (!activeCapture || !hasScreenshot || !selectedCrop || !hasBothTabPixels);
    updateAutoOcrButtonLabel();
    captureButton.disabled = !activeCapture || isAutoCaptureRunning;
    captureButton.textContent = hasScreenshot ? "Refresh screenshot" : "Take screenshot";
    resetCropButton.disabled =
        selectionMode === "table"
            ? !selectedCrop
            : !selectedTabPixels[
            selectionMode === "autonomousPixel"
                ? SkillsList.Autonomous
                : SkillsList.Driving
            ];
    tableCropModeButton.disabled = !hasScreenshot || isAutoCaptureRunning;
    autonomousPixelModeButton.disabled = !hasScreenshot || isAutoCaptureRunning;
    drivingPixelModeButton.disabled = !hasScreenshot || isAutoCaptureRunning;
    tableCropModeButton.setAttribute("aria-pressed", String(selectionMode === "table"));
    autonomousPixelModeButton.setAttribute(
        "aria-pressed",
        String(selectionMode === "autonomousPixel")
    );
    drivingPixelModeButton.setAttribute(
        "aria-pressed",
        String(selectionMode === "drivingPixel")
    );
    cropInstructions.textContent =
        selectionMode === "table"
            ? "Drag across the score table in the screenshot to select it."
            : "Move over a plain tab background to magnify it, then click the exact pixel. Avoid text, borders, and icons.";

    const cropLabel = selectedCrop
        ? `Table: ${Math.round(selectedCrop.width)} × ${Math.round(selectedCrop.height)} px`
        : "Table crop not selected";
    const autonomousPoint = selectedTabPixels[SkillsList.Autonomous];
    const drivingPoint = selectedTabPixels[SkillsList.Driving];
    const autonomousLabel = autonomousPoint
        ? `Autonomous pixel (${Math.round(autonomousPoint.x)}, ${Math.round(autonomousPoint.y)})`
        : "Autonomous pixel not selected";
    const drivingLabel = drivingPoint
        ? `Driving pixel (${Math.round(drivingPoint.x)}, ${Math.round(drivingPoint.y)})`
        : "Driving pixel not selected";
    cropDimensions.textContent = `${cropLabel} · ${autonomousLabel} · ${drivingLabel}`;
}

function clearCurrentSelection(): void {
    if (isAutoCaptureRunning) stopAutoCapture();
    if (selectionMode === "table") {
        selectedCrop = null;
    } else {
        selectedTabPixels[
            selectionMode === "autonomousPixel"
                ? SkillsList.Autonomous
                : SkillsList.Driving
        ] = null;
        readActiveSkillsList();
    }
    dragStart = null;
    hidePixelMagnifier();
    drawCropOverlay();
    updateCropControls();
}

function clearSelections(): void {
    selectedCrop = null;
    selectedTabPixels = {
        [SkillsList.Autonomous]: null,
        [SkillsList.Driving]: null,
    };
    selectionMode = "table";
    dragStart = null;
    tabDetectionStatus.textContent = "Tab detection is not configured yet.";
    hidePixelMagnifier();
    drawCropOverlay();
    updateCropControls();
}

function drawCropOverlay(): void {
    overlayContext.clearRect(0, 0, cropOverlay.width, cropOverlay.height);

    if (selectedCrop) {
        const { x, y, width, height } = selectedCrop;
        overlayContext.fillStyle = "rgb(5 10 20 / 55%)";
        overlayContext.fillRect(0, 0, cropOverlay.width, cropOverlay.height);
        overlayContext.clearRect(x, y, width, height);
        overlayContext.strokeStyle = "#aab6ff";
        overlayContext.lineWidth = Math.max(2, screenshotCanvas.width / 700);
        overlayContext.strokeRect(x, y, width, height);
    }

    for (const tab of [SkillsList.Autonomous, SkillsList.Driving]) {
        const point = selectedTabPixels[tab];
        if (!point) continue;

        const { x, y } = point;
        const radius = Math.max(7, screenshotCanvas.width / 120);
        if (selectedCrop) {
            overlayContext.clearRect(x - radius, y - radius, radius * 2, radius * 2);
        }
        const markerColor = tab === SkillsList.Autonomous ? "#5ce1e6" : "#ffcf70";
        overlayContext.strokeStyle = markerColor;
        overlayContext.lineWidth = Math.max(2, screenshotCanvas.width / 700);
        overlayContext.beginPath();
        overlayContext.arc(x, y, radius, 0, Math.PI * 2);
        overlayContext.stroke();
        overlayContext.beginPath();
        overlayContext.moveTo(x - radius * 1.5, y);
        overlayContext.lineTo(x + radius * 1.5, y);
        overlayContext.moveTo(x, y - radius * 1.5);
        overlayContext.lineTo(x, y + radius * 1.5);
        overlayContext.stroke();
        overlayContext.fillStyle = markerColor;
        overlayContext.font = `${Math.max(12, screenshotCanvas.width / 70)}px sans-serif`;
        overlayContext.fillText(
            tab === SkillsList.Autonomous ? "Auto" : "Driving",
            x + radius + 4,
            y - radius
        );
    }
}

function pointerPosition(event: PointerEvent): { x: number; y: number } {
    const bounds = cropOverlay.getBoundingClientRect();
    return {
        x: Math.max(
            0,
            Math.min(
                screenshotCanvas.width,
                ((event.clientX - bounds.left) / bounds.width) * screenshotCanvas.width
            )
        ),
        y: Math.max(
            0,
            Math.min(
                screenshotCanvas.height,
                ((event.clientY - bounds.top) / bounds.height) * screenshotCanvas.height
            )
        ),
    };
}

function rectangleBetween(
    start: { x: number; y: number },
    end: { x: number; y: number }
): CropRectangle {
    return {
        x: Math.min(start.x, end.x),
        y: Math.min(start.y, end.y),
        width: Math.abs(end.x - start.x),
        height: Math.abs(end.y - start.y),
    };
}

function hidePixelMagnifier(): void {
    pixelMagnifier.hidden = true;
}

function showPixelMagnifier(event: PointerEvent): void {
    const position = pointerPosition(event);
    const pixelX = Math.min(screenshotCanvas.width - 1, Math.floor(position.x));
    const pixelY = Math.min(screenshotCanvas.height - 1, Math.floor(position.y));
    const sourceSize = Math.min(17, screenshotCanvas.width, screenshotCanvas.height);
    const sourceX = Math.max(
        0,
        Math.min(screenshotCanvas.width - sourceSize, pixelX - Math.floor(sourceSize / 2))
    );
    const sourceY = Math.max(
        0,
        Math.min(screenshotCanvas.height - sourceSize, pixelY - Math.floor(sourceSize / 2))
    );

    pixelMagnifierContext.imageSmoothingEnabled = false;
    pixelMagnifierContext.drawImage(
        screenshotCanvas,
        sourceX,
        sourceY,
        sourceSize,
        sourceSize,
        0,
        0,
        pixelMagnifierCanvas.width,
        pixelMagnifierCanvas.height
    );

    const zoom = pixelMagnifierCanvas.width / sourceSize;
    const targetX = (pixelX - sourceX) * zoom;
    const targetY = (pixelY - sourceY) * zoom;
    pixelMagnifierContext.strokeStyle = "#080d17";
    pixelMagnifierContext.lineWidth = 4;
    pixelMagnifierContext.strokeRect(targetX, targetY, zoom, zoom);
    pixelMagnifierContext.strokeStyle = "#fff2a6";
    pixelMagnifierContext.lineWidth = 2;
    pixelMagnifierContext.strokeRect(targetX, targetY, zoom, zoom);

    const [red, green, blue] = screenshotContext.getImageData(pixelX, pixelY, 1, 1).data;
    const tabName =
        selectionMode === "autonomousPixel" ? "Autonomous" : "Driving";
    pixelMagnifierReadout.textContent = `${tabName} · RGB(${red}, ${green}, ${blue})`;
    pixelMagnifier.hidden = false;

    const areaBounds = previewArea.getBoundingClientRect();
    const magnifierWidth = pixelMagnifier.offsetWidth;
    const magnifierHeight = pixelMagnifier.offsetHeight;
    const localX = event.clientX - areaBounds.left;
    const localY = event.clientY - areaBounds.top;
    const horizontalMargin = magnifierWidth / 2 + 8;
    const left = Math.max(
        horizontalMargin,
        Math.min(areaBounds.width - horizontalMargin, localX)
    );
    const placeAbove = localY >= magnifierHeight + 20;
    pixelMagnifier.style.left = `${left}px`;
    pixelMagnifier.style.top = `${placeAbove ? localY - 12 : localY + 12}px`;
    pixelMagnifier.style.transform = placeAbove
        ? "translate(-50%, -100%)"
        : "translate(-50%, 0)";
}

function readActiveSkillsList(): SkillsList | null {
    const autonomousPoint = selectedTabPixels[SkillsList.Autonomous];
    const drivingPoint = selectedTabPixels[SkillsList.Driving];
    if (!autonomousPoint || !drivingPoint) {
        const missingTab = autonomousPoint ? "Driving" : "Autonomous";
        tabDetectionStatus.textContent = `Pick a plain background pixel inside the ${missingTab} tab to complete tab detection.`;
        return null;
    }

    const readPixel = (point: TabSamplePoint): readonly [number, number, number] => {
        const data = screenshotContext.getImageData(
            Math.floor(point.x),
            Math.floor(point.y),
            1,
            1
        ).data;
        return [data[0], data[1], data[2]];
    };
    const autonomousRgb = readPixel(autonomousPoint);
    const drivingRgb = readPixel(drivingPoint);
    const activeSkillsList = identifyActiveSkillsList(autonomousRgb, drivingRgb);
    tabDetectionStatus.textContent = activeSkillsList
        ? `Active list: ${activeSkillsList}.`
        : `Tab samples disagree: Autonomous RGB(${autonomousRgb.join(", ")}) and Driving RGB(${drivingRgb.join(", ")}). Re-pick pixels on plain tab backgrounds.`;
    return activeSkillsList;
}

function setSelectionMode(mode: SelectionMode): void {
    if (isAutoCaptureRunning) stopAutoCapture();
    selectionMode = mode;
    updateCropControls();

    if (mode === "table") {
        setStatus("Drag over the score table to select the OCR crop.");
    } else {
        const tabName =
            mode === "autonomousPixel" ? SkillsList.Autonomous : SkillsList.Driving;
        setStatus(`Move over a plain background pixel in the ${tabName} tab, then click it in the magnifier.`);
    }
}

function stopAutoCapture(): void {
    if (autoCaptureTimeout !== null) {
        window.clearTimeout(autoCaptureTimeout);
        autoCaptureTimeout = null;
    }

    isAutoCaptureRunning = false;
    updateCropControls();
}

function stopCapture(): void {
    const capture = activeCapture;
    if (!capture) return;

    stopAutoCapture();
    activeCapture = null;
    if (capture.videoTrack) capture.videoTrack.onended = null;
    capture.stream.getTracks().forEach((track) => track.stop());
    capture.video.srcObject = null;
    toggleButton.textContent = "Start screen sharing";
    updateCropControls();
    setStatus(
        previewArea.dataset.empty === "false"
            ? "Screen sharing stopped. Your screenshot is still available."
            : "Screen sharing stopped."
    );
}

async function startCapture(): Promise<void> {
    if (isStartingCapture || activeCapture) return;

    isStartingCapture = true;
    toggleButton.disabled = true;
    const mediaOptions: WindowDisplayMediaOptions = {
        video: { displaySurface: "window", cursor: "never" },
        audio: false,
    };
    let stream: MediaStream | null = null;
    let video: HTMLVideoElement | null = null;

    try {
        stream = await navigator.mediaDevices.getDisplayMedia(mediaOptions);
        const captureVideo = document.createElement("video");
        video = captureVideo;
        captureVideo.srcObject = stream;
        captureVideo.muted = true;
        await captureVideo.play();

        if (captureVideo.readyState < HTMLMediaElement.HAVE_METADATA) {
            await new Promise<void>((resolve, reject) => {
                captureVideo.addEventListener("loadedmetadata", () => resolve(), { once: true });
                captureVideo.addEventListener(
                    "error",
                    () => reject(new Error("The shared screen could not be loaded.")),
                    { once: true }
                );
            });
        }
        await waitForVideoFrame(captureVideo);

        const capture: ActiveCapture = {
            stream,
            video: captureVideo,
            videoTrack: stream.getVideoTracks()[0],
        };
        activeCapture = capture;
        if (capture.videoTrack) {
            capture.videoTrack.contentHint = "text";
            capture.videoTrack.onended = stopCapture;
        }

        isStartingCapture = false;
        toggleButton.disabled = false;
        toggleButton.textContent = "Stop screen sharing";
        updateCropControls();
        setStatus("Screen sharing is active. Capturing the initial screenshot...");
        takeScreenshot();
    } catch (error) {
        stream?.getTracks().forEach((track) => track.stop());
        if (video) video.srcObject = null;
        isStartingCapture = false;
        toggleButton.disabled = false;
        setStatus(`Could not start screen sharing: ${errorMessage(error)}`);
    }
}

function updateScreenshot(video: HTMLVideoElement): boolean {
    if (video.videoWidth === 0 || video.videoHeight === 0) {
        return false;
    }

    const previousWidth = screenshotCanvas.width;
    const previousHeight = screenshotCanvas.height;
    if (previousWidth !== video.videoWidth || previousHeight !== video.videoHeight) {
        if (selectedCrop && previousWidth > 1 && previousHeight > 1) {
            const scaleX = video.videoWidth / previousWidth;
            const scaleY = video.videoHeight / previousHeight;
            selectedCrop = {
                x: selectedCrop.x * scaleX,
                y: selectedCrop.y * scaleY,
                width: selectedCrop.width * scaleX,
                height: selectedCrop.height * scaleY,
            };
        }
        if (previousWidth > 1 && previousHeight > 1) {
            for (const tab of [SkillsList.Autonomous, SkillsList.Driving]) {
                const point = selectedTabPixels[tab];
                if (point) {
                    selectedTabPixels[tab] = {
                        x: point.x * (video.videoWidth / previousWidth),
                        y: point.y * (video.videoHeight / previousHeight),
                    };
                }
            }
        }

        screenshotCanvas.width = video.videoWidth;
        screenshotCanvas.height = video.videoHeight;
        cropOverlay.width = video.videoWidth;
        cropOverlay.height = video.videoHeight;
    }

    screenshotContext.drawImage(video, 0, 0, screenshotCanvas.width, screenshotCanvas.height);
    previewArea.dataset.empty = "false";
    emptyState.hidden = true;
    imageDimensions.textContent = `${video.videoWidth} × ${video.videoHeight} px`;
    drawCropOverlay();
    updateCropControls();
    return true;
}

function takeScreenshot(): void {
    if (isAutoCaptureRunning) stopAutoCapture();
    if (!activeCapture) {
        setStatus("Start screen sharing before taking a screenshot.");
        return;
    }

    if (!updateScreenshot(activeCapture.video)) {
        setStatus("The shared screen is not ready yet. Please try again.");
        return;
    }

    clearSelections();
    skillsMatchAccumulator.clear();
    screenshotCapturedAt = new Date();
    lastActiveCaptureAt = {
        [SkillsList.Autonomous]: null,
        [SkillsList.Driving]: null,
    };
    latestUnparsedLines = [];
    renderResultTables([], latestUnparsedLines);
    renderMatchActivity([]);
    lastCaptureTime.textContent = "Waiting for the first OCR capture.";
    parseSummary.textContent = "";
    setStatus("Screenshot captured. Select the table crop and one colour pixel from each tab.");
}

async function initializeOcrWorker(): Promise<void> {
    setStatus("Loading OCR models for this browser...");
    await ocrWorkerClient.initialize();
}

function queueSelectedCrop(
    capturedAt: Date,
    skillsList: SkillsList | null,
    startedAt: number
): void {
    if (!selectedCrop) return;
    const crop = selectedCrop;
    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = Math.max(1, Math.round(crop.width));
    cropCanvas.height = Math.max(1, Math.round(crop.height));
    const cropContext = cropCanvas.getContext("2d");

    if (!cropContext) {
        setStatus("Could not prepare the selected crop for OCR.");
        if (isAutoCaptureRunning) {
            scheduleNextAutoCapture(MIN_AUTO_CAPTURE_INTERVAL_MS);
        }
        return;
    }

    cropContext.drawImage(
        screenshotCanvas,
        crop.x,
        crop.y,
        crop.width,
        crop.height,
        0,
        0,
        cropCanvas.width,
        cropCanvas.height
    );
    void processOcrCapture({
        canvas: cropCanvas,
        capturedAt,
        skillsList,
        startedAt,
    });
}

async function processOcrCapture(capture: OcrCapture): Promise<void> {
    try {
        const recognitionStartedAt = performance.now();
        const lines = await ocrWorkerClient
            .recognize(capture.canvas)
            .finally(() => {
                lastOcrDurationMs = performance.now() - recognitionStartedAt;
            });
        const { records, unparsedLines } = parseSkillsMatchRows(
            lines,
            undefined,
            capture.skillsList
        );
        const newRows = skillsMatchAccumulator.addBatch(records);
        const accumulatedRows = skillsMatchAccumulator.getRows();
        latestUnparsedLines = unparsedLines;
        renderResultTables(accumulatedRows, unparsedLines);
        renderMatchActivity(accumulatedRows);

        lastCaptureTime.textContent = `Last OCR capture: ${formatLocalDateTime(capture.capturedAt)}`;
        const incompleteCount = accumulatedRows.filter(
            (record) =>
                !record.timestamp ||
                !record.time ||
                record.score === null ||
                record.division === null
        ).length;
        const rowSummary = `${accumulatedRows.length} unique row${accumulatedRows.length === 1 ? "" : "s"} accumulated; ${newRows} new this capture`;
        const incompleteSummary =
            incompleteCount > 0
                ? `; ${incompleteCount} row${incompleteCount === 1 ? "" : "s"} have missing fields`
                : "";
        const unparsedSummary =
            unparsedLines.length > 0
                ? `; ${unparsedLines.length} OCR line${unparsedLines.length === 1 ? "" : "s"} need review`
                : "";
        parseSummary.textContent = `${rowSummary}${incompleteSummary}${unparsedSummary}.`;
        const completionMessage =
            unparsedLines.length > 0
                ? `OCR complete. ${accumulatedRows.length} unique rows accumulated; ${unparsedLines.length} lines need review.`
                : `OCR complete. ${accumulatedRows.length} unique row${accumulatedRows.length === 1 ? "" : "s"} accumulated.`;
        setStatus(completionMessage);
    } catch (error) {
        setStatus(`OCR failed: ${errorMessage(error)}`);
    } finally {
        updateOcrIntervalDisplay(lastOcrDurationMs);
        if (isAutoCaptureRunning) {
            const elapsedSinceCaptureMs = performance.now() - capture.startedAt;
            scheduleNextAutoCapture(
                getNextCaptureDelayMs(lastOcrDurationMs, elapsedSinceCaptureMs)
            );
        }
    }
}

function scheduleNextAutoCapture(delayMs: number): void {
    if (!isAutoCaptureRunning) return;
    if (autoCaptureTimeout !== null) {
        window.clearTimeout(autoCaptureTimeout);
    }

    autoCaptureTimeout = window.setTimeout(() => {
        autoCaptureTimeout = null;
        captureAutoFrame();
    }, delayMs);
}

function captureAutoFrame(): void {
    if (!isAutoCaptureRunning || !activeCapture) return;
    const startedAt = performance.now();
    if (!updateScreenshot(activeCapture.video)) {
        setStatus("The shared screen is not ready yet.");
        scheduleNextAutoCapture(MIN_AUTO_CAPTURE_INTERVAL_MS);
        return;
    }

    if (!selectedCrop) {
        setStatus("Select the table crop before continuing automatic OCR.");
        stopAutoCapture();
        return;
    }

    const capturedAt = new Date();
    screenshotCapturedAt = capturedAt;
    const activeSkillsList = readActiveSkillsList();
    if (activeSkillsList) {
        recordActiveTabObservation(activeSkillsList, capturedAt);
    }
    queueSelectedCrop(
        capturedAt,
        activeSkillsList,
        startedAt
    );
}

async function startAutoCapture(): Promise<void> {
    if (
        isAutoCaptureRunning ||
        !activeCapture ||
        !selectedCrop ||
        !selectedTabPixels[SkillsList.Autonomous] ||
        !selectedTabPixels[SkillsList.Driving]
    ) {
        return;
    }

    isAutoCaptureRunning = true;
    updateCropControls();
    setStatus("Loading OCR models before starting automatic capture...");

    try {
        await initializeOcrWorker();
        if (!isAutoCaptureRunning) return;

        updateOcrIntervalDisplay(null);
        setStatus(
            "Auto OCR is running. Screenshot intervals follow OCR duration, with a one-second minimum."
        );
        captureAutoFrame();
    } catch (error) {
        stopAutoCapture();
        setStatus(`Could not start automatic OCR: ${errorMessage(error)}`);
    }
}

toggleButton.addEventListener("click", () => {
    if (activeCapture) {
        stopCapture();
    } else {
        void startCapture();
    }
});

captureButton.addEventListener("click", takeScreenshot);

tableCropModeButton.addEventListener("click", () => setSelectionMode("table"));
autonomousPixelModeButton.addEventListener("click", () =>
    setSelectionMode("autonomousPixel")
);
drivingPixelModeButton.addEventListener("click", () =>
    setSelectionMode("drivingPixel")
);

cropOverlay.addEventListener("pointerdown", (event: PointerEvent) => {
    if (previewArea.dataset.empty !== "false") return;

    if (isAutoCaptureRunning) stopAutoCapture();
    if (selectionMode !== "table") {
        const position = pointerPosition(event);
        const tab =
            selectionMode === "autonomousPixel"
                ? SkillsList.Autonomous
                : SkillsList.Driving;
        selectedTabPixels[tab] = {
            x: Math.min(screenshotCanvas.width - 1, Math.floor(position.x)),
            y: Math.min(screenshotCanvas.height - 1, Math.floor(position.y)),
        };
        hidePixelMagnifier();
        drawCropOverlay();
        updateCropControls();
        const activeSkillsList = readActiveSkillsList();
        if (activeSkillsList && screenshotCapturedAt) {
            recordActiveTabObservation(activeSkillsList, screenshotCapturedAt);
        }
        if (!selectedTabPixels[SkillsList.Autonomous] || !selectedTabPixels[SkillsList.Driving]) {
            const missingTab =
                selectedTabPixels[SkillsList.Autonomous] ? "Driving" : "Autonomous";
            setStatus(`${tab} pixel selected. Now pick one in the ${missingTab} tab.`);
        } else {
            setStatus(
                activeSkillsList
                    ? `Both tab pixels selected. ${activeSkillsList} is active in this screenshot.`
                    : "The tab pixels do not show one white and one light-grey tab. Re-pick them on plain backgrounds."
            );
        }
        return;
    }

    dragStart = pointerPosition(event);
    selectedCrop = rectangleBetween(dragStart, dragStart);
    cropOverlay.setPointerCapture(event.pointerId);
    drawCropOverlay();
    updateCropControls();
});

cropOverlay.addEventListener("pointermove", (event: PointerEvent) => {
    if (previewArea.dataset.empty !== "false") return;
    if (selectionMode !== "table") {
        showPixelMagnifier(event);
        return;
    }

    hidePixelMagnifier();
    if (!dragStart) return;

    selectedCrop = rectangleBetween(dragStart, pointerPosition(event));
    drawCropOverlay();
    updateCropControls();
});

function finishCrop(event: PointerEvent): void {
    if (!dragStart || selectionMode !== "table") return;

    selectedCrop = rectangleBetween(dragStart, pointerPosition(event));
    dragStart = null;
    if (selectedCrop.width < 4 || selectedCrop.height < 4) selectedCrop = null;

    drawCropOverlay();
    updateCropControls();
    setStatus(
        selectedCrop
            ? "Table area selected. Start adaptive auto OCR to capture and recognise it (minimum one-second interval)."
            : "Selection was too small. Drag over the table to select a larger area."
    );
}

cropOverlay.addEventListener("pointerup", finishCrop);
cropOverlay.addEventListener("pointercancel", finishCrop);
cropOverlay.addEventListener("pointerleave", hidePixelMagnifier);

resetCropButton.addEventListener("click", () => {
    clearCurrentSelection();
    setStatus(
        selectionMode === "table"
            ? "Table crop cleared. Drag over the table to select it again."
            : "Tab pixel cleared. Pick a background pixel inside both tabs."
    );
});

autoOcrButton.addEventListener("click", () => {
    clearDataButton.disabled = false;
    if (isAutoCaptureRunning) {
        stopAutoCapture();
        setStatus("Automatic OCR stopped.");
    } else {
        void startAutoCapture();
    }
});

clearDataButton.addEventListener("click", () => {
    if (clearDataButton.disabled) return;
    if (!confirm("Are you sure you want to clear all accumulated OCR results? This cannot be undone.")) {
        return;
    }
    skillsMatchAccumulator.clear();
    latestUnparsedLines = [];
    renderResultTables([], latestUnparsedLines);
    renderMatchActivity([]);
    lastCaptureTime.textContent = "Waiting for the first OCR capture.";
    parseSummary.textContent = "";
    setStatus("All accumulated OCR results have been cleared.");
});


window.addEventListener("beforeunload", () => {
    stopCapture();
});

renderResultTables([], latestUnparsedLines);
updateCropControls();
