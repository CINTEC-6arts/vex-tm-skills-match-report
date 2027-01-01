import { describe, expect, it } from "bun:test";
import { identifyActiveSkillsList } from "#src/tab-detection";
import { SkillsList } from "#src/table-parser";

describe("identifyActiveSkillsList", () => {
    it("identifies the tab whose sample is white while the other is light grey", () => {
        expect(
            identifyActiveSkillsList([255, 255, 255], [240, 240, 240])
        ).toBe(SkillsList.Autonomous);
        expect(
            identifyActiveSkillsList([240, 240, 240], [255, 255, 255])
        ).toBe(SkillsList.Driving);
    });

    it("leaves unrecognised or inconsistent sample pairs unclassified", () => {
        expect(
            identifyActiveSkillsList([40, 40, 40], [240, 240, 240])
        ).toBeNull();
        expect(
            identifyActiveSkillsList([247, 247, 247], [248, 248, 248])
        ).toBeNull();
        expect(
            identifyActiveSkillsList([255, 255, 255], [255, 255, 255])
        ).toBeNull();
        expect(
            identifyActiveSkillsList([240, 240, 240], [240, 240, 240])
        ).toBeNull();
    });

    it("tolerates small colour shifts from screen capture", () => {
        expect(
            identifyActiveSkillsList([250, 252, 249], [243, 241, 244])
        ).toBe(SkillsList.Autonomous);
    });
});
