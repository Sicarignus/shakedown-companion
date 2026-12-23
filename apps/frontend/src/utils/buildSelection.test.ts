/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type {
    RunePageEntry,
    StaticGameData,
    SummonerPairEntry,
} from "@shakedown/core/src/builds/types";
import { Role } from "@shakedown/core/src/models/Role";
import type { LiveRunes } from "../api/live-api";
import type { LcuModeMeta } from "../types/Aram";
import {
    applyManualRuneSelection,
    applyManualSkillMaxSelection,
    applyManualSummonerSelection,
    buildSelectionIdentityKey,
    createInitialBuildSelectionState,
    reconcileBuildSelectionIdentity,
    reconcileLiveBuildSelection,
} from "./buildSelection";
import {
    type LiveModeInput,
    areLcuModeMetasEqual,
    areLiveModeInputsEqual,
    areResolvedGameModeStatesEqual,
    resolveGameModeState,
} from "./gameMode";

const SAMPLE_PAGES: RunePageEntry[] = [
    {
        primaryStyleId: 8000,
        subStyleId: 8200,
        primaryPerks: [8008, 9111, 9104, 8014],
        secondaryPerks: [8233, 8236],
        statShards: [5005, 5008, 5001],
        games: 1500,
        pickrate: 0.65,
        winrate: 0.52,
    },
    {
        primaryStyleId: 8000,
        subStyleId: 8400,
        primaryPerks: [8021, 9111, 9104, 8014],
        secondaryPerks: [8444, 8451],
        statShards: [5005, 5008, 5011],
        games: 500,
        pickrate: 0.22,
        winrate: 0.535,
    },
];

const SAMPLE_SUMMONERS: SummonerPairEntry[] = [
    { spellIds: ["4", "7"], games: 1200, pickrate: 0.7, winrate: 0.52 },
    { spellIds: ["4", "21"], games: 400, pickrate: 0.25, winrate: 0.53 },
];

const SAMPLE_STATIC_DATA = {
    ddragonVersion: "16.24.1",
    updatedAt: "2026-12-15T00:00:00.000Z",
    champions: {},
    items: {},
    skillOrders: {},
    runeTrees: {},
} as unknown as StaticGameData;

describe("buildSelection stability across polls and transitions", () => {
    test("preserves manual rune & spell selection across repeated poll ticks with fresh references (SR & ARAM, Champ Select -> In-Game)", () => {
        const srMeta: LcuModeMeta = {
            queueId: 420,
            rawGameMode: "CLASSIC",
            mapId: 11,
            isCustomGame: false,
            pickType: "DRAFT_MODE",
            resolvedMode: "sr",
        };
        const srIdentity = buildSelectionIdentityKey("sr", "222", Role.Bottom);

        let state = createInitialBuildSelectionState(srIdentity);

        // 1. User manually picks non-default Rune Page #2 (index 1), Summoner Spells #2 (index 1), and Alt Skill Max #1
        state = applyManualRuneSelection(state, 1);
        state = applyManualSummonerSelection(state, 1);
        state = applyManualSkillMaxSelection(state, 1);
        expect(state.selectedRunePage).toBe(1);
        expect(state.selectedSummoner).toBe(1);
        expect(state.selectedSkillMaxIndex).toBe(1);
        expect(state.manualRuneSelected).toBe(true);
        expect(state.manualSummonerSelected).toBe(true);

        // 2. Repeated LCU/dataset polls produce fresh array/object references with same identity -> must stay reference-equal
        for (let i = 0; i < 5; i++) {
            const pollMode = resolveGameModeState({
                lcuModeMeta: { ...srMeta },
                liveSnapshot: {
                    phase: "not_in_game",
                    gameMode: null,
                    mapNumber: null,
                    detectedMode: null,
                },
                manualMode: "sr",
            });
            const pollIdentity = buildSelectionIdentityKey(
                pollMode.effectiveMode,
                "222",
                Role.Bottom,
            );
            const nextState = reconcileLiveBuildSelection(state, {
                identityKey: pollIdentity,
                isViewingLocalPlayerInGame: false,
                preserveEquippedSelection: false,
                liveRunes: null,
                runePages: SAMPLE_PAGES.map((p) => ({ ...p })),
                liveSpells: null,
                summoners: SAMPLE_SUMMONERS.map((s) => ({ ...s })),
                staticGameData: SAMPLE_STATIC_DATA,
            });
            expect(nextState).toBe(state);
            expect(nextState.selectedRunePage).toBe(1);
            expect(nextState.selectedSummoner).toBe(1);
        }

        // 3. Champ Select -> Loading -> In-Game transition for same champion/role preserves manual pick
        state = reconcileLiveBuildSelection(state, {
            identityKey: srIdentity,
            isViewingLocalPlayerInGame: false,
            preserveEquippedSelection: true,
            liveRunes: null,
            runePages: SAMPLE_PAGES,
            liveSpells: null,
            summoners: SAMPLE_SUMMONERS,
            staticGameData: SAMPLE_STATIC_DATA,
        });
        expect(state.selectedRunePage).toBe(1);
        expect(state.selectedSummoner).toBe(1);

        // Delayed Live Client API payload arrives with default (index 0) equipped runes & spells: MUST NOT overwrite manual choice
        state = reconcileLiveBuildSelection(state, {
            identityKey: srIdentity,
            isViewingLocalPlayerInGame: true,
            preserveEquippedSelection: true,
            liveRunes: {
                keystoneId: 8008,
                primaryStyleId: 8000,
                subStyleId: 8200,
                generalRuneIds: [8008, 9111, 9104, 8014, 8233, 8236],
                statShardIds: [5005, 5008, 5001],
            },
            runePages: SAMPLE_PAGES,
            liveSpells: [4, 7],
            summoners: SAMPLE_SUMMONERS,
            staticGameData: SAMPLE_STATIC_DATA,
        });
        expect(state.selectedRunePage).toBe(1);
        expect(state.selectedSummoner).toBe(1);
        expect(state.selectedSkillMaxIndex).toBe(1);

        // 4. Genuine role switch resets cleanly to index 0 and unlocks live matching
        state = reconcileBuildSelectionIdentity(
            state,
            buildSelectionIdentityKey("sr", "222", Role.Middle),
        );
        expect(state.selectedRunePage).toBe(0);
        expect(state.selectedSummoner).toBe(0);
        expect(state.selectedSkillMaxIndex).toBe(0);
        expect(state.manualRuneSelected).toBe(false);
        expect(state.manualSummonerSelected).toBe(false);

        // 5. Genuine champion switch resets cleanly to index 0
        state = applyManualRuneSelection(state, 1);
        state = applyManualSummonerSelection(state, 1);
        state = reconcileBuildSelectionIdentity(
            state,
            buildSelectionIdentityKey("sr", "103", Role.Middle),
        );
        expect(state.selectedRunePage).toBe(0);
        expect(state.selectedSummoner).toBe(0);

        // 6. Mode switch SR -> ARAM resets cleanly, and ARAM manual choice stays stable across polls
        state = applyManualRuneSelection(state, 1);
        const aramIdentity = buildSelectionIdentityKey("aram", "103", null);
        state = reconcileBuildSelectionIdentity(state, aramIdentity);
        expect(state.selectedRunePage).toBe(0);
        expect(state.selectedSummoner).toBe(0);

        state = applyManualRuneSelection(state, 1);
        state = applyManualSummonerSelection(state, 1);
        for (let i = 0; i < 4; i++) {
            const nextAramState = reconcileLiveBuildSelection(state, {
                identityKey: aramIdentity,
                isViewingLocalPlayerInGame: true,
                preserveEquippedSelection: true,
                liveRunes: {
                    keystoneId: 8008,
                    primaryStyleId: 8000,
                    subStyleId: 8200,
                    generalRuneIds: [8008, 9111, 9104, 8014, 8233, 8236],
                    statShardIds: [5005, 5008, 5001],
                },
                runePages: SAMPLE_PAGES.map((p) => ({ ...p })),
                liveSpells: [4, 7],
                summoners: SAMPLE_SUMMONERS.map((s) => ({ ...s })),
                staticGameData: SAMPLE_STATIC_DATA,
            });
            expect(nextAramState).toBe(state);
            expect(nextAramState.selectedRunePage).toBe(1);
            expect(nextAramState.selectedSummoner).toBe(1);
        }
    });

    test("auto-selects live equipped runes/spells ONCE when untouched, and never overrides subsequent manual clicks or transient loading dips", () => {
        let state = createInitialBuildSelectionState("sr:222:3");

        const liveRunesIndex1: LiveRunes = {
            keystoneId: 8021,
            primaryStyleId: 8000,
            subStyleId: 8400,
            generalRuneIds: [8021, 9111, 9104, 8014, 8444, 8451],
            statShardIds: [5005, 5008, 5011],
        };

        // Enter in-game without prior manual selection -> auto-matches index 1 & off-meta "equipped" spells
        state = reconcileLiveBuildSelection(state, {
            identityKey: "sr:222:3",
            isViewingLocalPlayerInGame: true,
            preserveEquippedSelection: true,
            liveRunes: liveRunesIndex1,
            runePages: SAMPLE_PAGES,
            liveSpells: [4, 14],
            summoners: SAMPLE_SUMMONERS,
            staticGameData: SAMPLE_STATIC_DATA,
        });
        expect(state.selectedRunePage).toBe(1);
        expect(state.selectedSummoner).toBe("equipped");

        // User manually clicks index 0 runes & index 1 spells in-game
        state = applyManualRuneSelection(state, 0);
        state = applyManualSummonerSelection(state, 1);

        // Transient live-client miss drops phase to loading briefly, then returns to in-game
        state = reconcileLiveBuildSelection(state, {
            identityKey: "sr:222:3",
            isViewingLocalPlayerInGame: false,
            preserveEquippedSelection: true,
            liveRunes: null,
            runePages: SAMPLE_PAGES,
            liveSpells: null,
            summoners: SAMPLE_SUMMONERS,
            staticGameData: SAMPLE_STATIC_DATA,
        });
        state = reconcileLiveBuildSelection(state, {
            identityKey: "sr:222:3",
            isViewingLocalPlayerInGame: true,
            preserveEquippedSelection: true,
            liveRunes: liveRunesIndex1,
            runePages: SAMPLE_PAGES,
            liveSpells: [4, 14],
            summoners: SAMPLE_SUMMONERS,
            staticGameData: SAMPLE_STATIC_DATA,
        });

        expect(state.selectedRunePage).toBe(0);
        expect(state.selectedSummoner).toBe(1);

        // Exiting back to Champ Select without preserveEquippedSelection clears stale "equipped" if selected
        let equippedState = createInitialBuildSelectionState("aram:103:none");
        equippedState = reconcileLiveBuildSelection(equippedState, {
            identityKey: "aram:103:none",
            isViewingLocalPlayerInGame: true,
            preserveEquippedSelection: true,
            liveRunes: null,
            runePages: SAMPLE_PAGES,
            liveSpells: [4, 14],
            summoners: SAMPLE_SUMMONERS,
            staticGameData: SAMPLE_STATIC_DATA,
        });
        expect(equippedState.selectedSummoner).toBe("equipped");

        equippedState = reconcileLiveBuildSelection(equippedState, {
            identityKey: "aram:103:none",
            isViewingLocalPlayerInGame: false,
            preserveEquippedSelection: false,
            liveRunes: null,
            runePages: SAMPLE_PAGES,
            liveSpells: null,
            summoners: SAMPLE_SUMMONERS,
            staticGameData: SAMPLE_STATIC_DATA,
        });
        expect(equippedState.selectedSummoner).toBe(0);
    });

    test("mode equality helpers treat structurally identical polling payloads as equal", () => {
        const metaA: LcuModeMeta = {
            queueId: 420,
            rawGameMode: "CLASSIC",
            mapId: 11,
            isCustomGame: false,
            pickType: "DRAFT_MODE",
            resolvedMode: "sr",
        };
        const metaB: LcuModeMeta = { ...metaA };
        expect(areLcuModeMetasEqual(metaA, metaB)).toBe(true);
        expect(
            areLcuModeMetasEqual(metaA, { ...metaA, queueId: 450 }),
        ).toBe(false);

        const liveA: LiveModeInput = {
            phase: "in_game",
            gameMode: "CLASSIC",
            mapNumber: 11,
            detectedMode: "sr",
        };
        expect(areLiveModeInputsEqual(liveA, { ...liveA })).toBe(true);
        expect(
            areLiveModeInputsEqual(liveA, { ...liveA, phase: "loading" }),
        ).toBe(false);

        const resolvedA = resolveGameModeState({
            lcuModeMeta: metaA,
            liveSnapshot: liveA,
            manualMode: "sr",
        });
        const resolvedB = resolveGameModeState({
            lcuModeMeta: metaB,
            liveSnapshot: { ...liveA },
            manualMode: "aram",
        });
        expect(areResolvedGameModeStatesEqual(resolvedA, resolvedB)).toBe(true);
        expect(
            areResolvedGameModeStatesEqual(resolvedA, {
                ...resolvedB,
                effectiveMode: "aram",
            }),
        ).toBe(false);
    });
});
