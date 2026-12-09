import { DialogContent, DialogHeader, DialogTitle } from "../common/Dialog";
import { useMedia } from "../../hooks/useMedia";
import { openExternalUrl } from "../../utils/sites";

export function FAQDialog() {
    const { isDesktop } = useMedia();
    return (
        <DialogContent class="max-w-2xl">
            <DialogHeader>
                <DialogTitle>FAQ</DialogTitle>
            </DialogHeader>
            <div>
                <h2 class="text-2xl uppercase">What is Shakedown?</h2>
                <p class="font-body">
                    Shakedown is a League of Legends drafting companion that
                    evaluates team compositions and suggests picks and bans
                    purely from statistical performance. The desktop app syncs
                    live with the League Client during Champion Select.
                </p>
            </div>

            <div>
                <h2 class="text-2xl uppercase">
                    How does Draft Score work?
                </h2>
                <p class="font-body">
                    Shakedown displays a <strong>Draft Score</strong> centered
                    at 50.00 (not raw Lolalytics winrate), combining three
                    normalized signals in Elo/logit space. Actual individual
                    champion winrates are shown directly on picked champion
                    cards and as &ldquo;Observed winrate&rdquo; in the breakdown
                    dialog:
                    <br />• <strong>Winrate × Pickrate Base:</strong> Base
                    winrates and pickrates come from the{" "}
                    <strong>current patch</strong> (with Bayesian smoothing
                    toward 50% for small early-patch samples). Positive winrate
                    spikes on very low-pickrate champions are dampened so
                    one-trick/counterpick outliers (e.g. 55% at 1% pickrate) do
                    not outrank strong mainstream picks (e.g. 54% at 5%
                    pickrate).
                    <br />• <strong>Zero-Sum Matchups &amp; Duos:</strong>{" "}
                    Pairwise matchup and ally synergy deltas are normalized
                    against each champion&apos;s own baseline and zero-sum
                    centered so no champion gets phantom matchup points against
                    the average field.
                    <br />• <strong>Lane &amp; Reliability Weighting:</strong>{" "}
                    Direct lane matchups (e.g. Mid vs Mid) and Bot/Jungle duos
                    are weighted significantly higher than cross-map pairs (e.g.
                    Top vs Support), and niche-pick matchup swings are scaled by
                    pickrate reliability.
                </p>
            </div>

            <div>
                <h2 class="text-2xl uppercase">
                    Why Current Patch vs. 30-day data?
                </h2>
                <p class="font-body">
                    Patches frequently shift champion strength and role
                    distributions, so base winrates, pickrates, and role
                    prediction default strictly to the{" "}
                    <strong>current patch</strong>. Individual pairwise matchup
                    and duo cells (over 490,000 combinations) would be too sparse
                    on a single patch, so normalized structural matchup/synergy
                    deltas come from the rolling 30-day window.
                </p>
            </div>

            <div>
                <h2 class="text-2xl uppercase">Where is the data from?</h2>
                <p class="font-body">
                    Match statistics come from{" "}
                    <button
                        type="button"
                        class="text-blue-500 hover:underline inline cursor-pointer"
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            openExternalUrl("https://lolalytics.com", isDesktop);
                        }}
                    >
                        Lolalytics
                    </button>{" "}
                    Emerald+ Ranked Solo/Duo across all regions (de-biased from
                    Lolalytics&apos; Emerald+ average winrate), combined with
                    static champion/item/rune metadata from Riot Data Dragon.
                    Desktop Champion Select sync connects directly to your
                    local League Client (LCU API).
                </p>
            </div>

            <div>
                <h2 class="text-2xl uppercase" id="faq-meta-focus">
                    How does Meta Focus work?
                </h2>
                <p class="font-body">
                    <strong>Meta Focus</strong> controls the balance between raw
                    winrate and pickrate reliability:
                    <br />• <strong>Meta:</strong> Strongest preference for
                    high-pickrate, battle-tested meta picks.
                    <br />• <strong>Balanced (Default):</strong> Penalizes
                    low-pickrate OTP/counterpick inflation while still
                    respecting genuine lane counters and synergies.
                    <br />• <strong>Pocket:</strong> Lighter pickrate penalty
                    for players who intentionally want niche or one-trick
                    picks surfaced higher.
                    <br />• <strong>Custom:</strong> Interactive Winrate vs.
                    Pickrate Curve Tuner inside Settings (meta presence scales
                    with pickrate to account for casual-player dilution on
                    high-PR staples while keeping deeply negative WR unboosted).
                </p>
            </div>

            <div>
                <h2 class="text-2xl uppercase">
                    Does Shakedown have any shortcomings?
                </h2>
                <p class="font-body">
                    Yes. Damage profile bars and early/late game scaling charts
                    are displayed purely as visual references and are
                    intentionally excluded from Draft Score calculations, since
                    no clean causal advantage can be isolated beyond what
                    already shows up in empirical matchup and duo data. Personal
                    player mastery, autofill, and subjective team comp labels are
                    also not tracked.
                </p>
            </div>
        </DialogContent>
    );
}
