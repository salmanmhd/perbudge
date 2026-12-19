"use client";

import { useState } from "react";
import { useClerk, useUser } from "@clerk/nextjs";
import { Loader2, LogOut, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface AccountViewProps {
  name: string;
  email: string;
  imageUrl?: string;
  onSignOut: () => Promise<void> | void;
  onManage: () => void;
  className?: string;
}

/** Who is signed in, with Manage account and Sign out. Asks once before signing out. */
export function AccountView({ name, email, imageUrl, onSignOut, onManage, className }: AccountViewProps) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const initial = (name || email || "?").trim().charAt(0).toUpperCase();

  return (
    <div className={cn("rounded-2xl border border-border/50 p-3", className)}>
      <div className="flex items-center gap-3">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">{initial}</span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{name || "Your account"}</p>
          {email && <p className="truncate text-xs text-muted-foreground">{email}</p>}
        </div>
        <button
          type="button"
          onClick={onManage}
          aria-label="Manage account"
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Settings2 className="h-4 w-4" />
        </button>
      </div>

      {asking ? (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-muted-foreground">Sign out of Perbudge on this device? Your data stays saved.</p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="flex-1"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onSignOut();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Sign out"}
            </Button>
            <Button type="button" variant="outline" size="sm" className="flex-1" disabled={busy} onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" className="mt-3 w-full gap-2" onClick={() => setAsking(true)}>
          <LogOut className="h-4 w-4" /> Sign out
        </Button>
      )}
    </div>
  );
}

/** The signed-in user's account row, wired to Clerk. Renders nothing when nobody is signed in. */
export function AccountCard({ className }: { className?: string }) {
  const { user, isLoaded, isSignedIn } = useUser();
  const clerk = useClerk();
  if (!isLoaded || !isSignedIn || !user) return null;
  return (
    <AccountView
      className={className}
      name={user.fullName || user.firstName || ""}
      email={user.primaryEmailAddress?.emailAddress ?? ""}
      imageUrl={user.imageUrl}
      onManage={() => clerk.openUserProfile()}
      onSignOut={() => clerk.signOut({ redirectUrl: "/" })}
    />
  );
}
