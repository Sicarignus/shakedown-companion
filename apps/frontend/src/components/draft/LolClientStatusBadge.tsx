import { Component, Match, Switch } from "solid-js";
import { ClientState, useLolClient } from "../../contexts/LolClientContext";
import { useMedia } from "../../hooks/useMedia";
import { tooltip } from "../../directives/tooltip";
import { cn } from "../../utils/style";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "../common/Dialog";
import { Icon } from "solid-heroicons";
import { questionMarkCircle } from "solid-heroicons/solid-mini";
// eslint-disable-next-line
tooltip;

const CHIP_CLASS =
    "inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-[#171A23] border border-white/[0.08] text-xs font-medium text-zinc-200 whitespace-nowrap leading-none";

export const LolClientStatusBadge: Component = () => {
    const { isDesktop } = useMedia();
    const { clientState, clientError } = useLolClient();

    return (
        <Switch>
            <Match when={!isDesktop}>
                <span
                    class={cn(CHIP_CLASS, "hidden md:inline-flex text-zinc-400")}
                    // @ts-ignore
                    use:tooltip={{
                        content: () =>
                            "Desktop app required for live League Client sync",
                        placement: "bottom",
                    }}
                >
                    <span class="w-[7px] h-[7px] rounded-full bg-zinc-500 shrink-0" />
                    <span>Web Mode</span>
                </span>
            </Match>
            <Match when={clientState() === ClientState.Disabled}>
                <span class={cn(CHIP_CLASS, "text-zinc-400")}>
                    <span class="w-[7px] h-[7px] rounded-full bg-zinc-500 shrink-0" />
                    <span>Disabled</span>
                </span>
            </Match>
            <Match when={clientState() === ClientState.MainMenu}>
                <span class={CHIP_CLASS}>
                    <span class="w-[7px] h-[7px] rounded-full bg-emerald-400 shrink-0" />
                    <span>Connected</span>
                </span>
            </Match>
            <Match when={clientState() === ClientState.InChampSelect}>
                <span class={CHIP_CLASS}>
                    <span class="w-[7px] h-[7px] rounded-full bg-emerald-400 shrink-0" />
                    <span>Champ Select</span>
                </span>
            </Match>
            <Match when={clientState() === ClientState.NotFound}>
                <Dialog>
                    <DialogTrigger
                        as="button"
                        type="button"
                        class={cn(
                            CHIP_CLASS,
                            "text-zinc-300 hover:bg-[#1F2430] hover:border-white/[0.14] transition-colors cursor-pointer",
                        )}
                    >
                        <span class="w-[7px] h-[7px] rounded-full bg-zinc-500 shrink-0" />
                        <span>Not Connected</span>
                        <Icon
                            path={questionMarkCircle}
                            class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                        />
                    </DialogTrigger>

                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>Can&apos;t find League Client</DialogTitle>
                        </DialogHeader>
                        <p class="text-sm text-zinc-300 leading-relaxed">
                            Could not find the League of Legends client. Make
                            sure it&apos;s running and you&apos;re logged in. If
                            that doesn&apos;t work, try starting Shakedown as
                            administrator.
                        </p>
                        <div class="text-xs text-zinc-400 space-y-1.5">
                            <div>Admin error:</div>
                            <div class="bg-[#101218] border border-white/[0.06] px-2.5 py-1.5 rounded-md font-mono text-zinc-300 break-words">
                                {clientError() ?? "No error"}
                            </div>
                        </div>
                    </DialogContent>
                </Dialog>
            </Match>
        </Switch>
    );
};
