export type SortDirection = "ascending" | "descending";
export type SortValue = string | number | null;

export interface SortableColumn<T> {
    label: string;
    getValue: (row: T) => SortValue;
}

export function sortByColumn<T>(
    rows: readonly T[],
    getValue: (row: T) => SortValue,
    direction: SortDirection
): T[] {
    const collator = new Intl.Collator(undefined, {
        numeric: false,
        sensitivity: "base",
    });

    return [...rows].sort((left, right) => {
        const leftValue = getValue(left);
        const rightValue = getValue(right);

        if (leftValue === null) return rightValue === null ? 0 : 1;
        if (rightValue === null) return -1;

        const comparison =
            typeof leftValue === "number" && typeof rightValue === "number"
                ? leftValue - rightValue
                : collator.compare(String(leftValue), String(rightValue));

        return direction === "ascending" ? comparison : -comparison;
    });
}
