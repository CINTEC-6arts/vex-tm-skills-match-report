import { describe, expect, it } from "bun:test";
import { getLatestMatchRecord } from "#src/latest-match-record";
import { SkillsList } from "#src/table-parser";
import type { SkillsMatchRecord } from "#src/table-parser";

function makeRecord(
    id: number,
    skillsList: SkillsList | null
): SkillsMatchRecord {
    return {
        id,
        time: `time ${id}`,
        timestamp: null,
        teamCode: "4815E",
        score: null,
        division: null,
        skillsList,
    };
}

describe("getLatestMatchRecord", () => {
    it("returns the highest-ID record for the requested list", () => {
        const records = [
            makeRecord(14, SkillsList.Autonomous),
            makeRecord(19, SkillsList.Driving),
            makeRecord(21, SkillsList.Autonomous),
            makeRecord(25, null),
        ];

        expect(
            getLatestMatchRecord(records, SkillsList.Autonomous)?.id
        ).toBe(21);
        expect(getLatestMatchRecord(records, SkillsList.Driving)?.id).toBe(19);
    });

    it("returns null when no record is classified for that list", () => {
        expect(
            getLatestMatchRecord(
                [makeRecord(14, null)],
                SkillsList.Autonomous
            )
        ).toBeNull();
    });
});
