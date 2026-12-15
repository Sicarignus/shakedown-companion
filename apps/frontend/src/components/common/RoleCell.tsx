import { Role } from "@shakedown/core/src/models/Role";
import { RoleIcon } from "../icons/roles/RoleIcon";

export function RoleCell(props: { role: Role }) {
    return (
        <div class="flex items-center justify-center">
            <RoleIcon role={props.role} class="h-6" />
        </div>
    );
}
