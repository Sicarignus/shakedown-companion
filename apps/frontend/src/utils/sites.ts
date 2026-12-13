import { invoke } from "@tauri-apps/api/core";

export const openExternalUrl = (url: string, isDesktop: boolean) => {
    if (isDesktop) {
        void invoke("open_external_url", { url }).catch((err) => {
            console.error("Failed to open external URL:", err);
        });
    } else {
        window.open(url, "_blank", "noopener,noreferrer");
    }
};
