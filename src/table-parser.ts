export enum Division {
    ES = "Elementary School",
    MS = "Middle School"
}

export enum SkillsList {
    Autonomous = "Autonomous Coding Skills",
    Driving = "Driving Skills"
}

export interface SkillsMatchRecord {
    id: number;
    time: string;
    timestamp: Temporal.ZonedDateTime | null;
    teamCode: string;
    score: number | null;
    division: Division | null;
    skillsList: SkillsList | null;
}

export interface ParsedSkillsMatchRows {
    records: SkillsMatchRecord[];
    unparsedLines: string[];
}

const TEAM_NUMBER_PATTERN = /\b([1-9][0-9]{2,4})\s*([A-Z])\b/i;
const TIMESTAMP_PATTERN =
    /(\d{1,2})\s*\/\s*(\d{1,2})\s*(\d{1,2})\s*:\s*(\d{2})\s*([AP])(?:\s*M)?/i;

function isHeaderLine(line: string): boolean {
    return ["id", "time", "team", "score", "age"].every((word) =>
        new RegExp(`\\b${word}\\b`, "i").test(line)
    );
}

function parseDivision(text: string): Division | null {
    const compactText = text.toLowerCase().replace(/[^a-z]/g, "");
    if (compactText.startsWith("middle") || compactText.startsWith("middl")) {
        return Division.MS;
    }
    if (compactText.startsWith("element") || compactText.startsWith("elem")) {
        return Division.ES;
    }
    return null;
}

function parseTimestamp(
    text: string,
    referenceDate: Temporal.ZonedDateTime
): Temporal.ZonedDateTime | null {
    const match = TIMESTAMP_PATTERN.exec(text);
    if (!match) return null;

    const month = Number(match[1]);
    const day = Number(match[2]);
    const hour = Number(match[3]);
    const minute = Number(match[4]);
    if (
        month < 1 ||
        month > 12 ||
        day < 1 ||
        day > 31 ||
        hour < 1 ||
        hour > 12 ||
        minute > 59
    ) {
        return null;
    }

    const hour24 = (hour % 12) + (match[5].toUpperCase() === "P" ? 12 : 0);
    for (let year = referenceDate.year; year >= referenceDate.year - 8; year -= 1) {
        try {
            const timestamp = Temporal.ZonedDateTime.from({
                timeZone: referenceDate.timeZoneId,
                year,
                month,
                day,
                hour: hour24,
                minute,
                second: 0,
                millisecond: 0,
            });
            if (Temporal.ZonedDateTime.compare(timestamp, referenceDate) <= 0) {
                return timestamp;
            }
        } catch (error) {
            if (!(error instanceof RangeError)) throw error;
        }
    }

    return null;
}

function parseSkillsMatchLine(
    line: string,
    referenceDate: Temporal.ZonedDateTime,
    skillsList: SkillsList | null
): SkillsMatchRecord | null {
    const idMatch = line.match(/^(\d+)/);
    const teamMatch = TEAM_NUMBER_PATTERN.exec(line);
    if (!idMatch || !teamMatch || teamMatch.index < idMatch[0].length) return null;

    const id = Number(idMatch[1]);
    if (!Number.isSafeInteger(id)) return null;

    const teamEnd = teamMatch.index + teamMatch[0].length;
    const afterTeam = line.slice(teamEnd).trim();
    const scoreMatch = afterTeam.match(/^[^\d]*(\d+)/);
    const score = scoreMatch ? Number(scoreMatch[1]) : null;
    const ageText = scoreMatch
        ? afterTeam.slice(scoreMatch[0].length).trim()
        : afterTeam;

    if (score !== null && !Number.isSafeInteger(score)) return null;

    return {
        id,
        time: line.slice(idMatch[0].length, teamMatch.index).trim(),
        timestamp: parseTimestamp(
            line.slice(idMatch[0].length, teamMatch.index).trim(),
            referenceDate
        ),
        teamCode: `${teamMatch[1]}${teamMatch[2]}`.toUpperCase(),
        score,
        division: parseDivision(ageText),
        skillsList,
    };
}

export function parseSkillsMatchRows(
    lines: readonly string[],
    referenceDate: Temporal.ZonedDateTime = Temporal.Now.zonedDateTimeISO(),
    skillsList: SkillsList | null = null
): ParsedSkillsMatchRows {
    const records: SkillsMatchRecord[] = [];
    const unparsedLines: string[] = [];

    for (const input of lines) {
        const line = input.trim().replace(/\s+/g, " ");
        if (!line || isHeaderLine(line)) continue;

        const record = parseSkillsMatchLine(line, referenceDate, skillsList);
        if (record) {
            records.push(record);
        } else {
            unparsedLines.push(line);
        }
    }

    return { records, unparsedLines };
}
