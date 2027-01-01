import { describe, expect, it } from "bun:test";
import { sortByColumn } from "#src/table-sorting";

describe("sortByColumn", () => {
    it("sorts numeric values in both directions without mutating the input", () => {
        const rows = [{ score: 10 }, { score: 2 }, { score: 1 }];

        expect(sortByColumn(rows, (row) => row.score, "ascending")).toEqual([
            { score: 1 },
            { score: 2 },
            { score: 10 },
        ]);
        expect(sortByColumn(rows, (row) => row.score, "descending")).toEqual([
            { score: 10 },
            { score: 2 },
            { score: 1 },
        ]);
        expect(rows).toEqual([{ score: 10 }, { score: 2 }, { score: 1 }]);
    });

    it("sorts team codes lexicographically and keeps missing values last", () => {
        const rows = [
            { team: "10A" },
            { team: null },
            { team: "2A" },
        ];

        expect(sortByColumn(rows, (row) => row.team, "ascending")).toEqual([
            { team: "10A" },
            { team: "2A" },
            { team: null },
        ]);
        expect(sortByColumn(rows, (row) => row.team, "descending")).toEqual([
            { team: "2A" },
            { team: "10A" },
            { team: null },
        ]);
    });
});
