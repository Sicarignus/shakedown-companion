import {
    JSXElement,
    createContext,
    createMemo,
    createSignal,
    onCleanup,
    onMount,
    useContext,
} from "solid-js";
import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { type Update, check } from "@tauri-apps/plugin-updater";
import { useMedia } from "../hooks/useMedia";

const FALLBACK_APP_VERSION = "1.5.1";
const STARTUP_UPDATE_CHECK_DELAY_MS = 2500;
const UPDATE_CHECK_TIMEOUT_MS = 10_000;

export type UpdaterStatus =
    | "idle"
    | "checking"
    | "available"
    | "up_to_date"
    | "downloading"
    | "error";

function createUpdaterContext() {
    const { isDesktop } = useMedia();
    const [appVersion, setAppVersion] = createSignal(FALLBACK_APP_VERSION);
    const [status, setStatus] = createSignal<UpdaterStatus>("idle");
    const [availableUpdate, setAvailableUpdate] = createSignal<Update | null>(
        null,
    );
    const [downloadProgress, setDownloadProgress] = createSignal<number | null>(
        null,
    );
    const [errorMessage, setErrorMessage] = createSignal<string | null>(null);
    const [dismissed, setDismissed] = createSignal(false);

    const availableVersion = createMemo(() => {
        const ver = availableUpdate()?.version?.trim() ?? "";
        if (!ver) return null;
        return ver.startsWith("v") ? ver.slice(1) : ver;
    });

    const releaseNotes = createMemo(
        () => availableUpdate()?.body?.trim() ?? "",
    );

    const releaseDate = createMemo(() => availableUpdate()?.date ?? null);

    let disposed = false;
    let startupTimer: ReturnType<typeof setTimeout> | undefined;

    const releaseStoredUpdate = (next: Update | null) => {
        const prev = availableUpdate();
        if (prev && prev !== next) {
            void prev.close().catch(() => undefined);
        }
        setAvailableUpdate(next);
    };

    const checkForUpdates = async (options?: { silent?: boolean }) => {
        if (!isDesktop || disposed) return null;

        const currentStatus = status();
        if (currentStatus === "checking" || currentStatus === "downloading") {
            return availableUpdate();
        }

        const isSilent = options?.silent ?? false;
        setErrorMessage(null);
        if (!isSilent) {
            setStatus("checking");
        }

        try {
            const update = await check({ timeout: UPDATE_CHECK_TIMEOUT_MS });
            if (disposed) {
                if (update) {
                    void update.close().catch(() => undefined);
                }
                return null;
            }

            if (update) {
                releaseStoredUpdate(update);
                setDismissed(false);
                setStatus("available");
                return update;
            }

            releaseStoredUpdate(null);
            setStatus(isSilent ? "idle" : "up_to_date");
            return null;
        } catch (err) {
            if (disposed) return null;

            if (isSilent) {
                if (!availableUpdate()) {
                    setStatus("idle");
                }
                return null;
            }

            const message =
                err instanceof Error && err.message.trim().length > 0
                    ? err.message
                    : "Failed to check for updates.";
            setErrorMessage(message);
            setStatus("error");
            return null;
        }
    };

    const installUpdate = async () => {
        if (!isDesktop || disposed) return;
        const update = availableUpdate();
        if (!update || status() === "downloading") return;

        setErrorMessage(null);
        setDownloadProgress(null);
        setStatus("downloading");

        let totalBytes = 0;
        let downloadedBytes = 0;

        try {
            await update.downloadAndInstall((event) => {
                if (event.event === "Started") {
                    totalBytes = event.data.contentLength ?? 0;
                    downloadedBytes = 0;
                    setDownloadProgress(totalBytes > 0 ? 0 : null);
                } else if (event.event === "Progress") {
                    downloadedBytes += event.data.chunkLength;
                    if (totalBytes > 0) {
                        setDownloadProgress(
                            Math.min(
                                100,
                                Math.round((downloadedBytes / totalBytes) * 100),
                            ),
                        );
                    }
                } else if (event.event === "Finished") {
                    setDownloadProgress(100);
                }
            });

            await relaunch();
        } catch (err) {
            if (disposed) return;
            const message =
                err instanceof Error && err.message.trim().length > 0
                    ? err.message
                    : "Download or installation failed.";
            setErrorMessage(message);
            setStatus("error");
        }
    };

    const dismissBanner = () => {
        setDismissed(true);
    };

    onMount(() => {
        if (!isDesktop) return;

        void getVersion()
            .then((v) => {
                if (!disposed && v.trim()) {
                    setAppVersion(v.trim());
                }
            })
            .catch(() => undefined);

        startupTimer = setTimeout(() => {
            void checkForUpdates({ silent: true });
        }, STARTUP_UPDATE_CHECK_DELAY_MS);
    });

    onCleanup(() => {
        disposed = true;
        if (startupTimer !== undefined) {
            clearTimeout(startupTimer);
        }
        releaseStoredUpdate(null);
    });

    return {
        appVersion,
        status,
        availableUpdate,
        availableVersion,
        releaseNotes,
        releaseDate,
        downloadProgress,
        errorMessage,
        dismissed,
        checkForUpdates,
        installUpdate,
        dismissBanner,
    };
}

const UpdaterContext =
    createContext<ReturnType<typeof createUpdaterContext>>();

export function UpdaterProvider(props: { children: JSXElement }) {
    const ctx = createUpdaterContext();

    return (
        <UpdaterContext.Provider value={ctx}>
            {props.children}
        </UpdaterContext.Provider>
    );
}

export function useUpdater() {
    const useCtx = useContext(UpdaterContext);
    if (!useCtx) throw new Error("No UpdaterContext found");
    return useCtx;
}
