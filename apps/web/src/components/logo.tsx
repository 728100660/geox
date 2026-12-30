import { useRouteContext } from "@tanstack/react-router";
import { DEFAULT_APP_ICON, DEFAULT_APP_NAME } from "@workspace/config/constants";
import type { ClientConfig } from "@workspace/config/types";
import { cn } from "@workspace/ui/lib/utils";
import type { ComponentPropsWithoutRef } from "react";
import { m } from "@/paraglide/messages";

interface LogoProps extends ComponentPropsWithoutRef<"div"> {
	iconClassName?: string;
	textClassName?: string;
}

/** GOEX uses system fonts, so no display-wordmark font preload is needed. */
export function usesWordmarkFont(_branding: { icon?: string; name?: string } | undefined) {
	return false;
}

function hasCustomBranding(
	branding: { icon?: string; name?: string } | undefined,
): branding is { icon: string; name: string } {
	if (!branding?.icon || !branding?.name) return false;
	return branding.icon !== DEFAULT_APP_ICON || branding.name !== DEFAULT_APP_NAME;
}

export function Logo({ className, iconClassName, textClassName, ...props }: LogoProps) {
	const context = useRouteContext({ strict: false }) as { clientConfig?: ClientConfig };
	const branding = context.clientConfig?.branding;

	if (!hasCustomBranding(branding)) {
		return (
			<div {...props} className={cn("flex items-center gap-2", className)}>
				<img src={DEFAULT_APP_ICON} alt="" className={cn("size-7 shrink-0", iconClassName)} fetchPriority="low" />
				<span
					className={cn(
						"flex items-baseline gap-1 text-xl font-extrabold tracking-tight text-[#0b2a4a] dark:text-slate-50",
						textClassName,
					)}
				>
					GOEX
					<span className="text-[0.82em] font-semibold text-[#0891b2]">极搜</span>
				</span>
			</div>
		);
	}

	return (
		<div {...props} className={cn("flex items-center gap-2", className)}>
			{branding?.icon && (
				<img
					src={branding.icon}
					alt={m.name_logo({ name: branding.name })}
					className={cn("size-5", iconClassName)}
					fetchPriority="low"
				/>
			)}
			<span className={cn("text-base font-semibold", textClassName)}>{branding?.name}</span>
		</div>
	);
}
