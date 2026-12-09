import { checkCircle, exclamationCircle } from "solid-heroicons/outline";
import toast from "solid-toast";
import { Toast } from "../components/common/Toast";

export const createMustSelectToast = () => {
    return toast.custom(
        (t) => (
            <Toast
                t={t}
                icon={exclamationCircle}
                title="No pick selected"
                content="Select a pick first by clicking on one in the draft or opponent tab."
            />
        ),
        {
            duration: 3000,
        },
    );
};

export const createSuccessToast = (title: string, content: string) => {
    return toast.custom(
        (t) => (
            <Toast
                t={t}
                icon={checkCircle}
                title={title}
                content={content}
            />
        ),
        {
            duration: 3000,
        },
    );
};

export const createErrorToast = (title: string, content: string) => {
    return toast.custom(
        (t) => (
            <Toast
                t={t}
                icon={exclamationCircle}
                title={title}
                content={content}
            />
        ),
        {
            duration: 4000,
        },
    );
};
