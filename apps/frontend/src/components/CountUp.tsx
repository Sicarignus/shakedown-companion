import {
    Component,
    createEffect,
    createSignal,
    JSX,
    on,
    onCleanup,
    splitProps,
    untrack,
} from "solid-js";

type Props = {
    value: number;
    formatFn?: (value: number) => string;
} & JSX.HTMLAttributes<HTMLSpanElement>;

export const CountUp: Component<Props> = (props) => {
    const [, other] = splitProps(props, ["value", "formatFn"]);
    const [currentValue, setCurrentValue] = createSignal(
        untrack(() => props.value),
    );

    let rafId: number | null = null;

    const cancelPendingFrame = () => {
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
    };

    createEffect(
        on(
            () => props.value,
            (targetValue) => {
                cancelPendingFrame();

                if (!Number.isFinite(targetValue)) {
                    setCurrentValue(0.5);
                    return;
                }

                const previousTime = performance.now();

                const update = () => {
                    rafId = null;

                    const current = untrack(currentValue);
                    const diff = targetValue - current;
                    if (!Number.isFinite(diff) || Math.abs(diff) < 0.0001) {
                        setCurrentValue(targetValue);
                        return;
                    }

                    const deltaTime = (performance.now() - previousTime) / 1000;
                    const changeSign = diff > 0 ? 1 : -1;
                    const absoluteChange = Math.abs(diff * deltaTime) ** 1.6;
                    let change = absoluteChange * changeSign;
                    if (Math.abs(change) > Math.abs(diff)) {
                        change = diff;
                    }

                    setCurrentValue(current + change);
                    rafId = requestAnimationFrame(update);
                };

                update();
            },
        ),
    );

    onCleanup(cancelPendingFrame);

    return (
        <span
            {...other}
            class={other.class ? `tabular-nums ${other.class}` : "tabular-nums"}
        >
            {props.formatFn?.(currentValue()) ?? currentValue().toString()}
        </span>
    );
};
