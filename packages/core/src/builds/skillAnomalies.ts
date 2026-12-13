import type { BasicSpellSlot, SkillSlot } from "./types";

export type SkillAnomalyKind = "early_split" | "early_double";

export type SkillAnomaly = {
    kind: SkillAnomalyKind;
    badgeLabel: string;
    description: string;
    pivotLevels: number[];
};

export type SkillOrderAnalysis = {
    anomalies: SkillAnomaly[];
};

const BASIC_SLOTS: readonly BasicSpellSlot[] = ["Q", "W", "E"];

function isBasicSlot(slot: SkillSlot): slot is BasicSpellSlot {
    return slot === "Q" || slot === "W" || slot === "E";
}

function maxRankAtLevel(level: number) {
    return Math.min(5, Math.ceil(level / 2));
}

type LevelStep = {
    level: number;
    slot: SkillSlot;
    rankAfter: number;
    ranksBefore: Record<SkillSlot, number>;
};

export function analyzeSkillOrder(
    sequence: readonly SkillSlot[] | undefined,
): SkillOrderAnalysis {
    if (!sequence || sequence.length < 7) {
        return { anomalies: [] };
    }

    const ranks: Record<SkillSlot, number> = { Q: 0, W: 0, E: 0, R: 0 };
    const steps: LevelStep[] = [];
    let firstMaxSlot: BasicSpellSlot | undefined;
    let firstMaxLevel = 0;

    for (let i = 0; i < sequence.length; i++) {
        const slot = sequence[i]!;
        const level = i + 1;
        const ranksBefore: Record<SkillSlot, number> = { ...ranks };
        ranks[slot] += 1;

        steps.push({
            level,
            slot,
            rankAfter: ranks[slot],
            ranksBefore,
        });

        if (!firstMaxSlot && isBasicSlot(slot) && ranks[slot] === 5) {
            firstMaxSlot = slot;
            firstMaxLevel = level;
        }
    }

    // Fallback when a 4/4/1 split pauses a skill at Rank 4 without reaching Rank 5 by Lv 11
    if (!firstMaxSlot && sequence.length >= 10 && ranks.R < 3) {
        for (let i = steps.length - 1; i >= 0; i--) {
            const step = steps[i]!;
            if (isBasicSlot(step.slot) && step.rankAfter === 4) {
                firstMaxSlot = step.slot;
                firstMaxLevel = step.level;
                break;
            }
        }
    }

    const earlySplits: (SkillAnomaly & {
        pausedRank: number;
        lastPausedLevel: number;
    })[] = [];

    if (firstMaxSlot) {
        for (const candidate of BASIC_SLOTS) {
            if (candidate === firstMaxSlot) continue;

            let pausedRank = 0;
            let lastPausedLevel = 0;
            let hadVoluntaryRankUp = false;

            for (const step of steps) {
                if (step.level >= firstMaxLevel) break;
                if (step.slot !== candidate) continue;

                pausedRank = step.rankAfter;
                lastPausedLevel = step.level;

                if (
                    step.rankAfter >= 2 &&
                    step.ranksBefore[firstMaxSlot] < maxRankAtLevel(step.level)
                ) {
                    hadVoluntaryRankUp = true;
                }
            }

            if (pausedRank < 2 || pausedRank > 4 || !hadVoluntaryRankUp) {
                continue;
            }

            const pivotStep = steps.find(
                (step) =>
                    step.level > lastPausedLevel &&
                    step.level <= firstMaxLevel &&
                    step.slot === firstMaxSlot,
            );

            if (!pivotStep) continue;

            earlySplits.push({
                kind: "early_split",
                badgeLabel: `${pausedRank}\u00D7 ${candidate} \u2192 ${firstMaxSlot} MAX`,
                description: `Puts ${pausedRank} points into ${candidate} (through Lv ${lastPausedLevel}), then pivots to max ${firstMaxSlot} first at Lv ${pivotStep.level}.`,
                pivotLevels: [pivotStep.level],
                pausedRank,
                lastPausedLevel,
            });
        }
    }

    if (earlySplits.length > 0) {
        earlySplits.sort(
            (a, b) =>
                b.pausedRank - a.pausedRank ||
                b.lastPausedLevel - a.lastPausedLevel,
        );
        return {
            anomalies: earlySplits.map(
                ({ kind, badgeLabel, description, pivotLevels }) => ({
                    kind,
                    badgeLabel,
                    description,
                    pivotLevels,
                }),
            ),
        };
    }

    // Secondary check: 2nd point in a basic skill at Lv 3 before unlocking 3rd basic skill at Lv 4
    const lv3Step = steps[2];
    if (lv3Step && isBasicSlot(lv3Step.slot) && lv3Step.rankAfter === 2) {
        const ranksAfterLv3: Record<SkillSlot, number> = {
            ...lv3Step.ranksBefore,
            [lv3Step.slot]: lv3Step.rankAfter,
        };
        const missingBasic = BASIC_SLOTS.filter(
            (slot) => ranksAfterLv3[slot] === 0,
        );
        if (
            missingBasic.length === 1 &&
            ranksAfterLv3.R === 0 &&
            steps.slice(3).some((step) => step.slot === missingBasic[0])
        ) {
            return {
                anomalies: [
                    {
                        kind: "early_double",
                        badgeLabel: `2\u00D7 ${lv3Step.slot} @ LV3`,
                        description: `Takes a 2nd point in ${lv3Step.slot} at Lv 3 before unlocking ${missingBasic[0]} at Lv 4.`,
                        pivotLevels: [3],
                    },
                ],
            };
        }
    }

    return { anomalies: [] };
}
