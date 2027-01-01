import { SkillsList } from "#src/table-parser";
import type { SkillsMatchRecord } from "#src/table-parser";

export function getLatestMatchRecord(
    records: readonly SkillsMatchRecord[],
    skillsList: SkillsList
): SkillsMatchRecord | null {
    let latestRecord: SkillsMatchRecord | null = null;
    for (const record of records) {
        if (
            record.skillsList === skillsList &&
            (!latestRecord || record.id > latestRecord.id)
        ) {
            latestRecord = record;
        }
    }
    return latestRecord;
}
