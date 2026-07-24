import PipelineRunner from "@/components/PipelineRunner";

export default function Home() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="mb-2 text-2xl font-bold text-gray-900">SDD Runner</h1>
      <p className="mb-6 text-sm text-gray-600">
        아이디어를 한 줄 입력하면 Plan → Design → Build → Review 순서로
        실시간 스트리밍되는 산출물을 확인할 수 있습니다.
      </p>
      <PipelineRunner />
    </main>
  );
}
