import { describe, expect, it } from "bun:test";
import { summarizeTeamMatches } from "#src/team-match-summary";
import { SkillsList } from "#src/table-parser";
import type { SkillsMatchRecord } from "#src/table-parser";

function makeRecord(
    teamCode: string,
    id: number,
    skillsList: SkillsList | null
): SkillsMatchRecord {
    return {
        id,
        time: "",
        timestamp: null,
        teamCode,
        score: null,
        division: null,
        skillsList,
    };
}

describe("summarizeTeamMatches", () => {
    it("counts each team's matches by detected list and includes unclassified rows", () => {
        const summary = summarizeTeamMatches([
            makeRecord("4815E", 1, SkillsList.Autonomous),
            makeRecord("4815E", 2, SkillsList.Autonomous),
            makeRecord("4815E", 3, SkillsList.Driving),
            makeRecord("4815E", 4, null),
            makeRecord("50013B", 5, SkillsList.Driving),
        ]);

        expect(summary).toEqual([
            {
                teamCode: "4815E",
                autonomousPlayed: 2,
                autonomousRemaining: 1,
                drivingPlayed: 1,
                drivingRemaining: 2,
                totalPlayed: 3,
                unclassified: 1,
            },
            {
                teamCode: "50013B",
                autonomousPlayed: 0,
                autonomousRemaining: 3,
                drivingPlayed: 1,
                drivingRemaining: 2,
                totalPlayed: 1,
                unclassified: 0,
            },
        ]);
    });

    it("does not show negative remaining matches when a team exceeds the limit", () => {
        const summary = summarizeTeamMatches([
            makeRecord("4815E", 1, SkillsList.Autonomous),
            makeRecord("4815E", 2, SkillsList.Autonomous),
            makeRecord("4815E", 3, SkillsList.Autonomous),
            makeRecord("4815E", 4, SkillsList.Autonomous),
        ]);

        expect(summary[0].autonomousPlayed).toBe(4);
        expect(summary[0].autonomousRemaining).toBe(0);
        expect(summary[0].totalPlayed).toBe(4);
    });
});
