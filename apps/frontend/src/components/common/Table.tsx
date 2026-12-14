import { Table as TanstackTable, flexRender, Row } from "@tanstack/solid-table";
import { createVirtualizer } from "@tanstack/solid-virtual";
import { For, JSX, Show, createMemo } from "solid-js";
import { cn } from "../../utils/style";
import { ContextMenu, ContextMenuTrigger } from "./ContextMenu";

interface Props<T> {
    table: TanstackTable<T>;
    onClickRow?: (row: Row<T>, e: MouseEvent | KeyboardEvent) => void;
    rowClassName?: (row: Row<T>) => string;
    /** Context menu content (e.g. a `ContextMenuContent`) shown on right click of a row. */
    rowContextMenu?: (row: Row<T>) => JSX.Element;
}

export function Table<T>(props: Props<T> & JSX.HTMLAttributes<HTMLDivElement>) {
    let tableEl: HTMLTableElement | undefined;

    const rows = createMemo(() => props.table.getRowModel().rows);

    const rowVirtualizer = createVirtualizer<Element, Element>({
        getScrollElement: () => tableEl!,
        estimateSize: () => 52,
        get count() {
            return rows().length;
        },
        overscan: 10,
    });

    const virtualRows = createMemo(() => rowVirtualizer.getVirtualItems());

    const paddingTop = () =>
        virtualRows().length > 0 ? virtualRows()?.[0]?.start || 0 : 0;
    const paddingBottom = () =>
        virtualRows().length > 0
            ? rowVirtualizer.getTotalSize() -
              (virtualRows()?.[virtualRows().length - 1]?.end || 0)
            : 0;

    return (
        <div
            ref={tableEl}
            {...props}
            class={cn(
                "rounded-lg border border-white/[0.06] bg-[#101218] overflow-auto max-h-full max-w-full",
                props.class,
            )}
        >
            <table
                class="min-w-full text-sm tabular-nums"
                classList={{
                    "divide-y divide-white/[0.06]": rows().length > 0,
                }}
            >
                <thead class="bg-[#101218] border-b border-white/[0.06] sticky top-0 z-1">
                    <For each={props.table.getHeaderGroups()}>
                        {(headerGroup) => (
                            <tr>
                                <For each={headerGroup.headers}>
                                    {(header, i) => (
                                        <th
                                            scope="col"
                                            class={cn(
                                                "py-2.5 px-2.5 text-left text-xs font-medium text-zinc-400 w-full whitespace-nowrap transition-colors",
                                                {
                                                    "pl-4": i() === 0,
                                                    "pr-4":
                                                        i() ===
                                                        headerGroup.headers
                                                            .length -
                                                            1,
                                                    "hover:bg-[#171A23] hover:text-zinc-200 cursor-default":
                                                        header.column.getCanSort(),
                                                },
                                                (
                                                    header.column.columnDef
                                                        .meta as any
                                                )?.headerClass,
                                            )}
                                            onClick={header.column.getToggleSortingHandler()}
                                        >
                                            <div class="flex items-center gap-1">
                                                {header.isPlaceholder
                                                    ? null
                                                    : flexRender(
                                                          header.column
                                                              .columnDef.header,
                                                          header.getContext(),
                                                      )}
                                                <Show
                                                    when={
                                                        header.column.getIsSorted() !==
                                                        false
                                                    }
                                                >
                                                    <span class="text-[10px]">
                                                        {
                                                            {
                                                                asc: " ▲",
                                                                desc: " ▼",
                                                            }[
                                                                header.column.getIsSorted() as string
                                                            ]
                                                        }
                                                    </span>
                                                </Show>
                                            </div>
                                        </th>
                                    )}
                                </For>
                            </tr>
                        )}
                    </For>
                </thead>
                <tbody class="divide-y divide-white/[0.06] bg-[#101218]">
                    <Show when={paddingTop() > 0}>
                        <tr>
                            <td style={{ height: `${paddingTop()}px` }} />
                        </tr>
                    </Show>
                    <For
                        each={virtualRows()
                            .map((i) => rows()[i.index])
                            .filter((r): r is Row<T> => Boolean(r))}
                    >
                        {(row) => (
                            <ContextMenu>
                                <ContextMenuTrigger
                                    as="tr"
                                    disabled={!props.rowContextMenu}
                                    class={cn(
                                        "transition-colors duration-150 ease-out group/row",
                                        Boolean(props.onClickRow) &&
                                            "hover:bg-[#171A23]",
                                        props.rowClassName?.(row),
                                    )}
                                    onClick={(e) => props.onClickRow?.(row, e)}
                                    tabindex={props.onClickRow ? 0 : undefined}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                            props.onClickRow?.(row, e);
                                        }
                                    }}
                                >
                                    <For each={row.getVisibleCells()}>
                                        {(cell, i) => (
                                            <td
                                                class={cn(
                                                    "whitespace-nowrap py-2 px-2.5 group/cell transition-colors",
                                                    {
                                                        "pl-4": i() === 0,
                                                        "pr-4":
                                                            i() ===
                                                            row.getVisibleCells()
                                                                .length -
                                                                1,
                                                        "hover:bg-[#1F2430] cursor-default":
                                                            Boolean(
                                                                (
                                                                    cell.column
                                                                        .columnDef
                                                                        .meta as any
                                                                )?.onClickCell,
                                                            ),
                                                    },
                                                    (
                                                        cell.column.columnDef
                                                            .meta as any
                                                    )?.cellClass,
                                                )}
                                                onClick={(e) =>
                                                    (
                                                        cell.column.columnDef
                                                            .meta as any
                                                    )?.onClickCell?.(
                                                        e,
                                                        cell.getContext(),
                                                    )
                                                }
                                            >
                                                {flexRender(
                                                    cell.column.columnDef.cell,
                                                    cell.getContext(),
                                                )}
                                            </td>
                                        )}
                                    </For>
                                </ContextMenuTrigger>
                                <Show when={props.rowContextMenu}>
                                    {props.rowContextMenu!(row)}
                                </Show>
                            </ContextMenu>
                        )}
                    </For>
                    <Show when={paddingBottom() > 0}>
                        <tr>
                            <td style={{ height: `${paddingBottom()}px` }} />
                        </tr>
                    </Show>
                    <Show when={rows().length === 0}>
                        <tr>
                            <td
                                class="py-8 px-2 text-center text-sm text-zinc-500"
                                colspan="100%"
                            >
                                No results
                            </td>
                        </tr>
                    </Show>
                </tbody>
                <Show
                    when={props.table
                        .getFooterGroups()
                        .flatMap((g) => g.headers)
                        .some((h) => h.column.columnDef.footer)}
                >
                    <tfoot class="bg-[#101218] border-t border-white/[0.06]">
                        <For each={props.table.getFooterGroups()}>
                            {(footerGroup) => (
                                <tr>
                                    <For each={footerGroup.headers}>
                                        {(footer, i) => (
                                            <th
                                                scope="col"
                                                class={cn(
                                                    "py-2.5 px-2.5 text-left text-xs font-medium text-zinc-400 w-full",
                                                    {
                                                        "pl-4": i() === 0,
                                                        "pr-4":
                                                            i() ===
                                                            footerGroup.headers
                                                                .length -
                                                                1,
                                                    },
                                                    (
                                                        footer.column.columnDef
                                                            .meta as any
                                                    )?.footerClass,
                                                )}
                                            >
                                                {footer.isPlaceholder
                                                    ? null
                                                    : flexRender(
                                                          footer.column
                                                              .columnDef.footer,
                                                          footer.getContext(),
                                                      )}
                                            </th>
                                        )}
                                    </For>
                                </tr>
                            )}
                        </For>
                    </tfoot>
                </Show>
            </table>
        </div>
    );
}
