import { VariantProps, cva } from "class-variance-authority";
import { JSX, splitProps } from "solid-js";
import { cn } from "../../utils/style";

export const buttonVariants = cva(
    "inline-flex items-center justify-center font-medium rounded-md transition ease-in-out duration-150",
    {
        variants: {
            variant: {
                primary:
                    "bg-[#1F2430] text-gray-100 border border-white/[0.11] hover:bg-[#272D3C]",
                secondary:
                    "text-gray-200 border border-white/[0.11] bg-[#171A23] hover:bg-[#1F2430]",
                transparent:
                    "hover:bg-white/[0.06] text-gray-300 hover:text-gray-100 disabled:pointer-events-none",
            },
            size: {
                default: "px-3.5 py-1.5 text-sm",
            },
        },
        defaultVariants: {
            variant: "primary",
            size: "default",
        },
    },
);

type Props = JSX.HTMLAttributes<HTMLButtonElement> &
    VariantProps<typeof buttonVariants>;

export function Button(props: Props) {
    const [local, other] = splitProps(props, ["children", "variant", "size"]);

    return (
        <button {...other} class={cn(buttonVariants(local), props.class)}>
            {local.children}
        </button>
    );
}
