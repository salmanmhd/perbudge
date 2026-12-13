import { AiChat } from "@/components/dashboard/ai-chat";

export default function AskAIPage() {
  return (
    <div className="mx-auto flex h-[calc(100dvh-5rem-env(safe-area-inset-bottom))] w-full max-w-[1100px] flex-col md:h-dvh md:p-4 lg:p-6">
      <AiChat />
    </div>
  );
}
