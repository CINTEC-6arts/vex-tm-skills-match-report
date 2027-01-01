import { SkillsList } from "#src/table-parser";

type RgbColor = readonly [red: number, green: number, blue: number];

const ACTIVE_TAB_COLOR: RgbColor = [255, 255, 255];
const INACTIVE_TAB_COLOR: RgbColor = [240, 240, 240];
const MAX_CHANNEL_DIFFERENCE = 6;

type PixelState = "active" | "inactive" | "unknown";

function colorDifference(left: RgbColor, right: RgbColor): number {
    return Math.max(
        Math.abs(left[0] - right[0]),
        Math.abs(left[1] - right[1]),
        Math.abs(left[2] - right[2])
    );
}

function classifyPixel(color: RgbColor): PixelState {
    const activeDifference = colorDifference(color, ACTIVE_TAB_COLOR);
    const inactiveDifference = colorDifference(color, INACTIVE_TAB_COLOR);

    if (
        activeDifference <= MAX_CHANNEL_DIFFERENCE &&
        activeDifference < inactiveDifference
    ) {
        return "active";
    }
    if (
        inactiveDifference <= MAX_CHANNEL_DIFFERENCE &&
        inactiveDifference < activeDifference
    ) {
        return "inactive";
    }
    return "unknown";
}

export function identifyActiveSkillsList(
    autonomousPixel: RgbColor,
    drivingPixel: RgbColor
): SkillsList | null {
    const autonomousState = classifyPixel(autonomousPixel);
    const drivingState = classifyPixel(drivingPixel);

    if (autonomousState === "active" && drivingState === "inactive") {
        return SkillsList.Autonomous;
    }
    if (autonomousState === "inactive" && drivingState === "active") {
        return SkillsList.Driving;
    }
    return null;
}
