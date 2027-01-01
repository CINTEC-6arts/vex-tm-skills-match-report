import { describe, expect, it } from "bun:test";
import { Division, parseSkillsMatchRows, SkillsList } from "#src/table-parser";
import type { SkillsMatchRecord } from "#src/table-parser";

const referenceDate = Temporal.ZonedDateTime.from(
    "2027-01-02T00:01:00+08:00[Asia/Hong_Kong]"
);

function serializeRecords(records: SkillsMatchRecord[]) {
    return records.map((record) => ({
        ...record,
        timestamp: record.timestamp?.toString() ?? null,
    }));
}

describe("parseSkillsMatchRows", () => {
    it("force-fits OCR rows and preserves mixed Chinese and English timestamps", () => {
        const result = parseSkillsMatchRows([
            "ID Time Scored Team # Score Age Group",
            "131 遇三 12/303:26P... 4815E 114 Middle Scho...",
            "133 通三 12/303:28 P... 50013B 48 Middle Scho..",
            "134 通三 12/303:28P... 4815B 44 Middle Scho...",
            "145 遇三 12/30 3:41 P.. 85202 M 116 Middle Sch...",
            "170 遇三 12/304:07 P... 9360 W 146 Middle Scho...",
            "197 温=12/304:36P 13251V 102 Middle School",
        ], referenceDate);

        expect({
            records: serializeRecords(result.records),
            unparsedLines: result.unparsedLines,
        }).toEqual({
            records: [
                {
                    id: 131,
                    time: "遇三 12/303:26P...",
                    timestamp: "2026-12-30T15:26:00+08:00[Asia/Hong_Kong]",
                    teamCode: "4815E",
                    score: 114,
                    division: Division.MS,
                    skillsList: null,
                },
                {
                    id: 133,
                    time: "通三 12/303:28 P...",
                    timestamp: "2026-12-30T15:28:00+08:00[Asia/Hong_Kong]",
                    teamCode: "50013B",
                    score: 48,
                    division: Division.MS,
                    skillsList: null,
                },
                {
                    id: 134,
                    time: "通三 12/303:28P...",
                    timestamp: "2026-12-30T15:28:00+08:00[Asia/Hong_Kong]",
                    teamCode: "4815B",
                    score: 44,
                    division: Division.MS,
                    skillsList: null,
                },
                {
                    id: 145,
                    time: "遇三 12/30 3:41 P..",
                    timestamp: "2026-12-30T15:41:00+08:00[Asia/Hong_Kong]",
                    teamCode: "85202M",
                    score: 116,
                    division: Division.MS,
                    skillsList: null,
                },
                {
                    id: 170,
                    time: "遇三 12/304:07 P...",
                    timestamp: "2026-12-30T16:07:00+08:00[Asia/Hong_Kong]",
                    teamCode: "9360W",
                    score: 146,
                    division: Division.MS,
                    skillsList: null,
                },
                {
                    id: 197,
                    time: "温=12/304:36P",
                    timestamp: "2026-12-30T16:36:00+08:00[Asia/Hong_Kong]",
                    teamCode: "13251V",
                    score: 102,
                    division: Division.MS,
                    skillsList: null,
                },
            ],
            unparsedLines: [],
        });
    });

    it("keeps ID and team code when optional cells cannot be read", () => {
        const result = parseSkillsMatchRows(
            ["135 週三 3:30 PM 4815C Middle"],
            referenceDate
        );

        expect(serializeRecords(result.records)).toEqual([
            {
                id: 135,
                time: "週三 3:30 PM",
                timestamp: null,
                teamCode: "4815C",
                score: null,
                division: Division.MS,
                skillsList: null,
            },
        ]);
        expect(result.unparsedLines).toEqual([]);
    });

    it("attaches the detected skills list to parsed rows", () => {
        const result = parseSkillsMatchRows(
            ["131 Wed 12/30 3:26 PM 4815E 114 Middle School"],
            referenceDate,
            SkillsList.Autonomous
        );

        expect(result.records[0].skillsList).toBe(SkillsList.Autonomous);
    });

    it("keeps OCR lines without an ID or valid team code for review", () => {
        const result = parseSkillsMatchRows([
            "131 Wed 12/30 3:26 PM 0123E 114 Middle School",
            "Wed 12/30 3:27 PM 4815E 114 High School",
        ], referenceDate);

        expect(result.records).toEqual([]);
        expect(result.unparsedLines).toEqual([
            "131 Wed 12/30 3:26 PM 0123E 114 Middle School",
            "Wed 12/30 3:27 PM 4815E 114 High School",
        ]);
    });
});
