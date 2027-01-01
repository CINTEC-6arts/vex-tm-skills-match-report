function pad(value: number): string {
    return String(value).padStart(2, "0");
}

function formatDateTimeParts(
    year: number,
    month: number,
    day: number,
    hour: number,
    minute: number,
    second: number
): string {
    return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)} @ ${pad(hour)}:${pad(minute)}:${pad(second)}`;
}

export function formatLocalDateTime(date: Date): string {
    return formatDateTimeParts(
        date.getFullYear(),
        date.getMonth() + 1,
        date.getDate(),
        date.getHours(),
        date.getMinutes(),
        date.getSeconds()
    );
}

export function formatZonedDateTime(dateTime: Temporal.ZonedDateTime): string {
    return formatDateTimeParts(
        dateTime.year,
        dateTime.month,
        dateTime.day,
        dateTime.hour,
        dateTime.minute,
        dateTime.second
    );
}

export function formatZonedTime(dateTime: Temporal.ZonedDateTime): string {
    return `${pad(dateTime.hour)}:${pad(dateTime.minute)}`;
}
