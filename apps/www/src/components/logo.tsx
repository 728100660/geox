import { cn } from "@workspace/ui/lib/utils";
import type { ComponentPropsWithoutRef } from "react";

export function Logo({ className, ...props }: ComponentPropsWithoutRef<"span">) {
	return (
		<span
			{...props}
			className={cn("flex items-center gap-2 text-2xl font-extrabold tracking-tight text-[#0b2a4a]", className)}
		>
			<img src="/icons/elmo-icon.svg" alt="" className="size-7 shrink-0" />
			<span>
				GOEX <span className="text-[0.82em] font-semibold text-[#0891b2]">极搜</span>
			</span>
		</span>
	);
}
