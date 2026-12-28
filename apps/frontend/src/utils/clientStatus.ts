export type ClientConnectionState =
    | "NotFound"
    | "MainMenu"
    | "InChampSelect"
    | "Disabled";

export type ClientStatusDisplay = {
    label: string;
    dotClass: string;
    buttonClass: string;
    tooltipText: string;
    isDisabled: boolean;
};

/**
 * Resolves label, Obsidian color classes, and tooltip copy for the interactive
 * header League Client status toggle button.
 */
export function getClientStatusDisplay(params: {
    clientState: ClientConnectionState;
    disabled: boolean;
    clientError?: string;
}): ClientStatusDisplay {
    if (params.disabled || params.clientState === "Disabled") {
        return {
            label: "Integration disabled",
            dotClass: "bg-rose-400",
            buttonClass:
                "bg-rose-500/10 border-rose-500/30 text-rose-400 hover:bg-rose-500/15 hover:border-rose-500/45",
            tooltipText:
                "League Client integration disabled — click to re-enable",
            isDisabled: true,
        };
    }

    if (params.clientState === "MainMenu") {
        return {
            label: "Connected",
            dotClass: "bg-emerald-400",
            buttonClass:
                "bg-[#171A23] border-white/[0.08] text-zinc-200 hover:bg-[#1F2430] hover:border-white/[0.14]",
            tooltipText:
                "League Client connected — click to disable integration",
            isDisabled: false,
        };
    }

    if (params.clientState === "InChampSelect") {
        return {
            label: "Champ Select",
            dotClass: "bg-emerald-400",
            buttonClass:
                "bg-[#171A23] border-white/[0.08] text-zinc-200 hover:bg-[#1F2430] hover:border-white/[0.14]",
            tooltipText:
                "League Client in Champ Select — click to disable integration",
            isDisabled: false,
        };
    }

    const errSuffix = params.clientError?.trim()
        ? ` (${params.clientError.trim().slice(0, 120)})`
        : "";
    return {
        label: "Not connected",
        dotClass: "bg-zinc-500",
        buttonClass:
            "bg-[#171A23] border-white/[0.08] text-zinc-300 hover:bg-[#1F2430] hover:border-white/[0.14]",
        tooltipText: `Waiting for League Client — click to disable integration${errSuffix}`,
        isDisabled: false,
    };
}
