import { describe, expect, it } from "bun:test";
import { SkillsMatchAccumulator } from "#src/record-accumulator";
import { Division, SkillsList } from "#src/table-parser";
import type { SkillsMatchRecord } from "#src/table-parser";

const firstTimestamp = Temporal.ZonedDateTime.from(
    "2026-12-30T15:26:00+08:00[Asia/Hong_Kong]"
);
const correctedTimestamp = Temporal.ZonedDateTime.from(
    "2026-12-30T15:28:00+08:00[Asia/Hong_Kong]"
);

function makeRecord(overrides: Partial<SkillsMatchRecord> = {}): SkillsMatchRecord {
    return {
        id: 131,
        time: "遇三 12/30 3:26P...",
        timestamp: null,
        teamCode: "4815E",
        score: null,
        division: null,
        skillsList: null,
        ...overrides,
    };
}

describe("SkillsMatchAccumulator", () => {
    it("deduplicates by ID and fills fields and tab classification from later captures", () => {
        const accumulator = new SkillsMatchAccumulator();
        accumulator.addBatch([makeRecord()]);
        const newRows = accumulator.addBatch([
            makeRecord({
                time: "遇三 12/30 3:26 PM",
                timestamp: firstTimestamp,
                score: 114,
                division: Division.MS,
                skillsList: SkillsList.Autonomous,
            }),
        ]);

        const [record] = accumulator.getRows();
        expect(newRows).toBe(0);
        expect(accumulator.getRows()).toHaveLength(1);
        expect(record.timestamp?.toString()).toBe(firstTimestamp.toString());
        expect(record.score).toBe(114);
        expect(record.division).toBe(Division.MS);
        expect(record.skillsList).toBe(SkillsList.Autonomous);
    });

    it("deduplicates the same ID across tabs and selects the most repeated timestamp", () => {
        const accumulator = new SkillsMatchAccumulator();
        accumulator.addBatch([
            makeRecord({
                timestamp: firstTimestamp,
                skillsList: SkillsList.Autonomous,
            }),
        ]);
        accumulator.addBatch([
            makeRecord({
                time: "遇三 12/30 3:28 PM",
                timestamp: correctedTimestamp,
                teamCode: "50013B",
                skillsList: SkillsList.Driving,
            }),
            makeRecord({ id: 132, teamCode: "50013B" }),
        ]);
        accumulator.addBatch([
            makeRecord({
                time: "遇三 12/30 3:28 PM",
                timestamp: correctedTimestamp,
                teamCode: "50013B",
                skillsList: SkillsList.Driving,
            }),
        ]);

        const records = accumulator.getRows();
        expect(records).toHaveLength(2);
        expect(records[0].timestamp?.toString()).toBe(correctedTimestamp.toString());
        expect(records[0].teamCode).toBe("4815E");
        expect(records[0].skillsList).toBe(SkillsList.Driving);
        expect(records[1].id).toBe(132);
        expect(records[1].teamCode).toBe("50013B");
    });
});
