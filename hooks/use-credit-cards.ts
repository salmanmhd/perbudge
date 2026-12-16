import { useCallback, useEffect, useState } from "react";
import { getCreditCards, type CardOption } from "@/lib/actions/accounts";

/**
 * The user's credit cards, loaded once when `enabled` first turns true.
 * `cards` is null while loading; `failed` lets a form say so and offer a retry
 * instead of silently showing nothing.
 */
export function useCreditCards(enabled: boolean) {
  const [cards, setCards] = useState<CardOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled || cards) return;
    let live = true;
    getCreditCards()
      .then((list) => {
        if (!live) return;
        setCards(list);
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [enabled, cards, attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  return { cards, failed, retry };
}

/** The chosen card if it is still one of `cards`, else the default, else the first. */
export function pickCard(cards: CardOption[] | null, chosen: string): string {
  if (!cards?.length) return "";
  return (cards.find((c) => c._id === chosen) ?? cards.find((c) => c.isDefault) ?? cards[0])._id;
}
