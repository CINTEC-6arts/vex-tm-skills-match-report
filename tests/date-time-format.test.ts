import { describe, expect, it } from "bun:test";
import {
    formatLocalDateTime,
    formatZonedDateTime,
    formatZonedTime,
} from "#src/date-time-format";

describe("date-time formatting", () => {
    it("formats local dates as yyyy-mm-dd @ hh:mm:ss", () => {
        const date = new Date(2027, 0, 2, 3, 4, 5);

        expect(formatLocalDateTime(date)).toBe("2027-01-02 @ 03:04:05");
    });

    it("formats zoned dates as yyyy-mm-dd @ hh:mm:ss", () => {
        const dateTime = Temporal.ZonedDateTime.from(
            "2027-01-02T03:04:05+08:00[Asia/Hong_Kong]"
        );

        expect(formatZonedDateTime(dateTime)).toBe("2027-01-02 @ 03:04:05");
    });

    it("formats zoned times as hh:mm", () => {
        const dateTime = Temporal.ZonedDateTime.from(
            "2027-01-02T03:04:05+08:00[Asia/Hong_Kong]"
        );

        expect(formatZonedTime(dateTime)).toBe("03:04");
    });
});
