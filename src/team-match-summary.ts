import { SkillsList } from "#src/table-parser";
import type { SkillsMatchRecord } from "#src/table-parser";

export const MAX_MATCHES_PER_LIST = 3;
export const MAX_TOTAL_MATCHES = MAX_MATCHES_PER_LIST * 2;

export interface TeamMatchSummary {
    teamCode: string;
    autonomousPlayed: number;
    autonomousRemaining: number;
    drivingPlayed: number;
    drivingRemaining: number;
    totalPlayed: number;
    unclassified: number;
}

interface TeamMatchCounts {
    teamCode: string;
    autonomousPlayed: number;
    drivingPlayed: number;
    unclassified: number;
}

export function summarizeTeamMatches(
    records: readonly SkillsMatchRecord[]
): TeamMatchSummary[] {
    const teams = new Map<string, TeamMatchCounts>();

    for (const record of records) {
        let counts = teams.get(record.teamCode);
        if (!counts) {
            counts = {
                teamCode: record.teamCode,
                autonomousPlayed: 0,
                drivingPlayed: 0,
                unclassified: 0,
            };
            teams.set(record.teamCode, counts);
        }

        if (record.skillsList === SkillsList.Autonomous) {
            counts.autonomousPlayed += 1;
        } else if (record.skillsList === SkillsList.Driving) {
            counts.drivingPlayed += 1;
        } else {
            counts.unclassified += 1;
        }
    }

    return [...teams.values()]
        .map((counts) => ({
            ...counts,
            autonomousRemaining: Math.max(
                0,
                MAX_MATCHES_PER_LIST - counts.autonomousPlayed
            ),
            drivingRemaining: Math.max(
                0,
                MAX_MATCHES_PER_LIST - counts.drivingPlayed
            ),
            totalPlayed: counts.autonomousPlayed + counts.drivingPlayed,
        }))
        .sort((left, right) => left.teamCode.localeCompare(right.teamCode));
}
