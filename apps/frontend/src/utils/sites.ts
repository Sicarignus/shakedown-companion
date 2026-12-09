import { invoke } from "@tauri-apps/api/core";
import { Role } from "@draftgap/core/src/models/Role";

const OP_GG_ROLES = ["top", "jungle", "mid", "adc", "support"] as const;

export const opGgChampionBuildUrl = (champion: string, role?: Role) => {
    const normalized = champion.toLowerCase();

    return role !== undefined
        ? `https://op.gg/lol/champions/${normalized}/build/${OP_GG_ROLES[role]}`
        : `https://op.gg/lol/champions/${normalized}/build`;
};

export const openExternalUrl = (url: string, isDesktop: boolean) => {
    if (isDesktop) {
        void invoke("open_external_url", { url }).catch((err) => {
            console.error("Failed to open external URL:", err);
        });
    } else {
        window.open(url, "_blank", "noopener,noreferrer");
    }
};
