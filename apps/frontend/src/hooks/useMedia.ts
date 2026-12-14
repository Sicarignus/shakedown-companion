import { createMediaQuery } from "./createMediaQuery";
import { isTauri } from "@tauri-apps/api/core";

export function useMedia() {
    const isDesktop = isTauri();
    const isMobileLayout = createMediaQuery("(max-width: 1179px)");
    const isPhoneLayout = createMediaQuery("(max-width: 767px)");

    return {
        isDesktop,
        isMobileLayout,
        isPhoneLayout,
    };
}
