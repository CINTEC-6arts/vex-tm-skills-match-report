import type { SkillsMatchRecord } from "#src/table-parser";

interface TimestampVote {
    timestamp: NonNullable<SkillsMatchRecord["timestamp"]>;
    time: string;
    occurrences: number;
}

interface AccumulatedRecord {
    record: SkillsMatchRecord;
    timestampVotes: Map<string, TimestampVote>;
}

const MAX_TIMESTAMP_CANDIDATES_PER_ROW = 4;

export class SkillsMatchAccumulator {
    private readonly records = new Map<string, AccumulatedRecord>();

    addBatch(records: readonly SkillsMatchRecord[]): number {
        const seen = new Set<string>();
        let addedRows = 0;

        for (const record of records) {
            const key = String(record.id);
            if (seen.has(key)) continue;
            seen.add(key);

            const accumulated = this.records.get(key);
            if (!accumulated) {
                const timestampVotes = new Map<string, TimestampVote>();
                if (record.timestamp) {
                    const timestampKey = record.timestamp.toString();
                    timestampVotes.set(timestampKey, {
                        timestamp: record.timestamp,
                        time: record.time,
                        occurrences: 1,
                    });
                }
                this.records.set(key, { record: { ...record }, timestampVotes });
                addedRows += 1;
                continue;
            }

            if (record.timestamp) {
                const timestampKey = record.timestamp.toString();
                const vote = accumulated.timestampVotes.get(timestampKey);
                if (vote) {
                    vote.occurrences += 1;
                } else {
                    if (accumulated.timestampVotes.size >= MAX_TIMESTAMP_CANDIDATES_PER_ROW) {
                        const selectedTimestamp = accumulated.record.timestamp?.toString();
                        let leastPopular: [string, TimestampVote] | null = null;
                        for (const candidate of accumulated.timestampVotes.entries()) {
                            if (candidate[0] === selectedTimestamp) continue;
                            if (
                                !leastPopular ||
                                candidate[1].occurrences < leastPopular[1].occurrences
                            ) {
                                leastPopular = candidate;
                            }
                        }
                        if (leastPopular) accumulated.timestampVotes.delete(leastPopular[0]);
                    }

                    accumulated.timestampVotes.set(timestampKey, {
                        timestamp: record.timestamp,
                        time: record.time,
                        occurrences: 1,
                    });
                }
            }

            let selectedVote = accumulated.record.timestamp
                ? accumulated.timestampVotes.get(accumulated.record.timestamp.toString())
                : undefined;
            for (const vote of accumulated.timestampVotes.values()) {
                if (!selectedVote || vote.occurrences > selectedVote.occurrences) {
                    selectedVote = vote;
                }
            }

            accumulated.record = {
                ...accumulated.record,
                time:
                    selectedVote?.time ??
                    (accumulated.record.timestamp
                        ? accumulated.record.time
                        : record.time || accumulated.record.time),
                timestamp: selectedVote?.timestamp ?? accumulated.record.timestamp,
                skillsList: record.skillsList ?? accumulated.record.skillsList,
                score: record.score ?? accumulated.record.score,
                division: record.division ?? accumulated.record.division,
            };
        }

        return addedRows;
    }

    getRows(): SkillsMatchRecord[] {
        return [...this.records.values()]
            .map(({ record }) => record)
            .sort((left, right) => left.id - right.id);
    }

    clear(): void {
        this.records.clear();
    }
}
