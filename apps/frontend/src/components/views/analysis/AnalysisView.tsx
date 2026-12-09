import { createSignal } from "solid-js";
import { Icon } from "solid-heroicons";
import {
    arrowDownTray,
    bookmark,
    clipboardDocument,
} from "solid-heroicons/solid";
import {
    extractLockedHistorySlots,
    normalizeBanSlots,
} from "@draftgap/core/src/draft/history";
import { ButtonGroup } from "../../common/ButtonGroup";
import { buttonVariants } from "../../common/Button";
import { DuoResultTable } from "./DuoResultTable";
import { IndividualChampionsResultTable } from "./IndividualChampionsResultTable";
import { MatchupResultTable } from "./MatchupResultTable";
import { DraftSummaryCards } from "./SummaryCards";
import { TotalChampionContributionTable } from "./TotalChampionContributionTable";
import { tooltip } from "../../../directives/tooltip";
import { Team } from "@draftgap/core/src/models/Team";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { getVisibleChampionKey, useDraft } from "../../../contexts/DraftContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftHistory } from "../../../contexts/DraftHistoryContext";
import { useUser } from "../../../contexts/UserContext";
import { useMedia } from "../../../hooks/useMedia";
import {
    DraftCardRenderInput,
    copyDraftCardPng,
    saveDraftCardPng,
} from "../../../utils/draftCardCanvas";
import { createErrorToast } from "../../../utils/toast";
import { cn } from "../../../utils/style";
import { ScalingChart } from "./ScalingChart";
// eslint-disable-next-line
tooltip;

export default function AnalysisView() {
    const {
        allyTeamComp,
        opponentTeamComp,
        allyDraftAnalysis,
        analyzeHovers,
        setAnalysisPick,
    } = useDraftAnalysis();
    const { allyTeam, opponentTeam, bans } = useDraft();
    const { dataset } = useDataset();
    const { config } = useUser();
    const { isDesktop } = useMedia();
    const { saveManualDraft } = useDraftHistory();
    const [showAllMatchups, setShowAllMatchups] = createSignal(false);
    const [pngBusy, setPngBusy] = createSignal(false);

    const buildActiveCardInput = (): DraftCardRenderInput | undefined => {
        const currDataset = dataset();
        const analysis = allyDraftAnalysis();
        if (!currDataset || !analysis) return undefined;

        const allySlots = allyTeam
            .filter(
                (p) =>
                    getVisibleChampionKey(p, analyzeHovers(), "ally") !==
                    undefined,
            )
            .map((p) => {
                const key = getVisibleChampionKey(p, analyzeHovers(), "ally")!;
                return {
                    championKey: key,
                    role:
                        p.role ??
                        [...allyTeamComp().entries()].find(
                            ([, k]) => k === key,
                        )?.[0],
                };
            });
        const opponentSlots = extractLockedHistorySlots(
            opponentTeam,
            opponentTeamComp(),
        );

        return {
            createdAt: new Date().toISOString(),
            patch: currDataset.version,
            allyTeam: allySlots,
            opponentTeam: opponentSlots,
            allyBans: normalizeBanSlots(bans.ally),
            opponentBans: normalizeBanSlots(bans.opponent),
            draftScore: analysis.draftScore,
            breakdown: { ...analysis.breakdown },
            result: null,
        };
    };

    const handleCopyActivePng = async () => {
        const currDataset = dataset();
        const card = buildActiveCardInput();
        if (!currDataset || !card) {
            createErrorToast(
                "Nothing to export",
                "Wait for dataset load before exporting.",
            );
            return;
        }
        setPngBusy(true);
        try {
            await copyDraftCardPng(card, currDataset, config, isDesktop);
        } finally {
            setPngBusy(false);
        }
    };

    const handleSaveActivePng = async () => {
        const currDataset = dataset();
        const card = buildActiveCardInput();
        if (!currDataset || !card) {
            createErrorToast(
                "Nothing to export",
                "Wait for dataset load before exporting.",
            );
            return;
        }
        setPngBusy(true);
        try {
            await saveDraftCardPng(card, currDataset, config, isDesktop);
        } finally {
            setPngBusy(false);
        }
    };

    const openChampionDraftAnalysisModal = (
        team: Team,
        championKey: string,
    ) => {
        setAnalysisPick({ team, championKey });
    };

    return (
        <div>
            <div class="flex flex-wrap items-center justify-end gap-2 mb-4">
                <button
                    type="button"
                    class={cn(
                        buttonVariants({ variant: "secondary" }),
                        "px-3 py-1.5 text-sm gap-1.5",
                    )}
                    onClick={() => void saveManualDraft()}
                >
                    <Icon path={bookmark} class="w-4 h-4" />
                    Save Draft
                </button>
                <button
                    type="button"
                    disabled={pngBusy()}
                    class={cn(
                        buttonVariants({ variant: "secondary" }),
                        "px-3 py-1.5 text-sm gap-1.5 disabled:opacity-50",
                    )}
                    onClick={() => void handleCopyActivePng()}
                >
                    <Icon path={clipboardDocument} class="w-4 h-4" />
                    Copy PNG
                </button>
                <button
                    type="button"
                    disabled={pngBusy()}
                    class={cn(
                        buttonVariants({ variant: "secondary" }),
                        "px-3 py-1.5 text-sm gap-1.5 disabled:opacity-50",
                    )}
                    onClick={() => void handleSaveActivePng()}
                >
                    <Icon path={arrowDownTray} class="w-4 h-4" />
                    Save PNG
                </button>
            </div>
            <DraftSummaryCards team="ally" />
            <DraftSummaryCards team="opponent" class="mb-12 mt-6" />

            <div
                class="flex-col md:flex-row flex gap-4 mb-8 overflow-hidden"
                id="total-result"
            >
                <div class="md:w-1/2">
                    <h3
                        class="text-3xl mb-1 uppercase ml-4"
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <>
                                    How much does every champion contribute to
                                    the draft in which aspect?
                                    <br />
                                    <br />
                                    <strong>BASE</strong>: Pickrate-adjusted
                                    champion Draft Score
                                    <br />
                                    <strong>MATCHUP</strong>: Weighted Draft
                                    Score of all champion matchups
                                    <br />
                                    <strong>DUO</strong>: Weighted Draft Score
                                    of all champion duos
                                    <br />
                                    <strong>TOTAL</strong>: Total Draft Score
                                    contribution of champion (BASE + MATCHUP +
                                    DUO)
                                </>
                            ),
                        }}
                    >
                        Ally overview
                    </h3>
                    <TotalChampionContributionTable
                        team="ally"
                        onClickChampion={(key) =>
                            openChampionDraftAnalysisModal("ally", key)
                        }
                    />
                </div>
                <div class="md:w-1/2">
                    <h3
                        class="text-3xl mb-1 uppercase ml-4"
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <>
                                    How much does every champion contribute to
                                    the draft in which aspect?
                                    <br />
                                    <br />
                                    <strong>BASE</strong>: Pickrate-adjusted
                                    champion Draft Score
                                    <br />
                                    <strong>MATCHUP</strong>: Weighted Draft
                                    Score of all champion matchups
                                    <br />
                                    <strong>DUO</strong>: Weighted Draft Score
                                    of all champion duos
                                    <br />
                                    <strong>TOTAL</strong>: Total Draft Score
                                    contribution of champion (BASE + MATCHUP +
                                    DUO)
                                </>
                            ),
                        }}
                    >
                        Opponent overview
                    </h3>
                    <TotalChampionContributionTable
                        team="opponent"
                        onClickChampion={(key) =>
                            openChampionDraftAnalysisModal("opponent", key)
                        }
                    />
                </div>
            </div>

            <div
                class="flex-col flex sm:flex-row gap-4 mb-8"
                id="champions-result"
            >
                <div class="sm:w-1/2">
                    <h3
                        class="text-3xl uppercase mb-1 ml-4"
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <>
                                    Pickrate-weighted individual champion
                                    ratings from the current patch
                                </>
                            ),
                        }}
                    >
                        Ally champions
                    </h3>
                    <IndividualChampionsResultTable
                        team="ally"
                        onClickChampion={(championKey) =>
                            openChampionDraftAnalysisModal("ally", championKey)
                        }
                    />
                </div>
                <div class="sm:w-1/2">
                    <h3
                        class="text-3xl uppercase mb-1 ml-4"
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <>
                                    Pickrate-weighted individual champion
                                    ratings from the current patch
                                </>
                            ),
                        }}
                    >
                        Opponent champions
                    </h3>
                    <IndividualChampionsResultTable
                        team="opponent"
                        onClickChampion={(championKey) =>
                            openChampionDraftAnalysisModal(
                                "opponent",
                                championKey,
                            )
                        }
                    />
                </div>
            </div>

            <div
                class="flex-col flex md:flex-row justify-between gap-2 md:items-end mb-2 items-end"
                id="matchup-result"
            >
                <div>
                    <h3
                        class="text-3xl uppercase ml-4"
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <>
                                    Weighted Draft Score contributions of all
                                    matchups between ally and opponent champions
                                </>
                            ),
                        }}
                    >
                        Matchups
                    </h3>
                    <p
                        class="text-neutral-500 uppercase ml-4"
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <>
                                    The individual champion winrates have been
                                    normalized (removed) before calculating the
                                    matchup winrates to remove the current meta
                                    bias of the matchup.
                                </>
                            ),
                        }}
                    >
                        Champion winrates normalized
                    </p>
                </div>
                <ButtonGroup
                    options={[
                        { label: "HEAD 2 HEAD", value: false },
                        { label: "ALL", value: true },
                    ]}
                    size="sm"
                    selected={showAllMatchups()}
                    onChange={setShowAllMatchups}
                />
            </div>
            <MatchupResultTable
                class="w-full mb-8"
                showAll={showAllMatchups()}
                onClickChampion={(team, championKey) =>
                    openChampionDraftAnalysisModal(team, championKey)
                }
            />

            <div class="flex-col md:flex-row flex gap-4 mb-8" id="duo-result">
                <div class="md:w-1/2">
                    <h3
                        class="text-3xl uppercase ml-4"
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <>
                                    Weighted Draft Score contributions of all
                                    duos in the ally draft
                                </>
                            ),
                        }}
                    >
                        Ally duos
                    </h3>
                    <p
                        class="text-neutral-500 uppercase ml-4 mb-2"
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <>
                                    The individual champion winrates have been
                                    normalized (removed) before calculating the
                                    duo winrates.
                                </>
                            ),
                        }}
                    >
                        Champion winrates normalized
                    </p>
                    <DuoResultTable
                        team="ally"
                        onClickChampion={(key) =>
                            openChampionDraftAnalysisModal("ally", key)
                        }
                    />
                </div>
                <div class="md:w-1/2">
                    <h3
                        class="text-3xl uppercase ml-4"
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <>
                                    Weighted Draft Score contributions of all
                                    duos in the opponent draft
                                </>
                            ),
                        }}
                    >
                        Opponent duos
                    </h3>
                    <p
                        class="text-neutral-500 uppercase ml-4 mb-2"
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <>
                                    The individual champion winrates have been
                                    normalized (removed) before calculating the
                                    duo winrates.
                                </>
                            ),
                        }}
                    >
                        Champion winrates normalized
                    </p>
                    <DuoResultTable
                        team="opponent"
                        onClickChampion={(key) =>
                            openChampionDraftAnalysisModal("opponent", key)
                        }
                    />
                </div>
            </div>

            {/* <div class="mb-2 mt-16 flex justify-center items-center gap-2">
                <div class="h-[3px] bg-neutral-700 w-24" />

                <h2 class="text-4xl uppercase text-neutral-500 text-center">
                    Misc
                </h2>

                <div class="h-[3px] bg-neutral-700 w-24" />
            </div> */}

            <div>
                <h3 class="text-3xl uppercase ml-4">Scaling</h3>
                <span
                    class="text-neutral-500 uppercase ml-4 mb-2"
                    // @ts-ignore
                    use:tooltip={{
                        content: (
                            <>
                                The overall team winrate has been normalized
                                (removed) before calculating the team winrate
                                over time.
                            </>
                        ),
                    }}
                >
                    Team winrate normalized
                </span>
                <div class="p-4 rounded-md bg-primary w-1/2 max-w-2xl h-64">
                    <ScalingChart />
                </div>
            </div>
        </div>
    );
}
