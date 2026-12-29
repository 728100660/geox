import { IconCheck, IconLanguage } from "@tabler/icons-react";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { UI_LOCALE_OPTIONS } from "@/lib/locale-config";
import { m } from "@/paraglide/messages";
import { getLocale, setLocale } from "@/paraglide/runtime";

export function LocaleSwitcher({ variant = "compact" }: { variant?: "compact" | "labeled" }) {
	const current = getLocale();

	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				aria-label={m.language()}
				title={m.language()}
				className={
					variant === "compact"
						? "text-muted-foreground hover:text-foreground inline-flex size-7 items-center justify-center rounded-md transition-colors"
						: "text-muted-foreground hover:text-foreground inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs transition-colors"
				}
			>
				<IconLanguage className="size-4" />
				{variant === "labeled" && <span>{UI_LOCALE_OPTIONS.find((o) => o.code === current)?.nativeLabel}</span>}
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" side="top" className="w-44">
				{UI_LOCALE_OPTIONS.map((option) => (
					<DropdownMenuItem
						key={option.code}
						className="cursor-pointer"
						onClick={() => {
							if (option.code !== current) void setLocale(option.code);
						}}
					>
						<span>{option.nativeLabel}</span>
						<span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
							{option.region}
							{option.code === current && <IconCheck className="size-3.5" />}
						</span>
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
