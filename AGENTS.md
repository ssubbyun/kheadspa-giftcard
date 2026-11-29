<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## K-HeadSpa QA, Debugging & Safe-Fix Guardrails

When testing, investigating bugs, or modifying code in this repository, you MUST follow this 3-stage discipline to prevent repeating past mistakes, breaking healthy features, or breaking whole-system builds with partial patches:

1. **Read Past Pitfalls First**: Before changing or debugging any code, read [`.agents/memory/known-pitfalls.md`](.agents/memory/known-pitfalls.md) and respect all constraints in [`.agents/memory/system-invariants.json`](.agents/memory/system-invariants.json).
2. **Test Designing & Verification (`kheadspa-qa-tester`)**: Run `pnpm qa` to execute the isolated E2E & invariant QA suite. When adding new features, add happy-path, boundary, and security regression scenarios to the QA suite.
3. **Read-Only Root Cause Diagnosis (`kheadspa-bug-hunter`)**: Never patch symptoms directly when a failure occurs. First run `pnpm qa:impact <file_or_symbol>` to trace all callers, dual-backend (`src/app/api/**` ↔ `functions/src/index.ts`), and dual-storage (`src/lib/storage.ts` ↔ `src/lib/firebase.ts`) dependencies, and produce `.agents/reports/bug-diagnosis.md` listing exact `Allowed Files to Modify`.
4. **Surgical Fix & Whole-System Gate (`kheadspa-code-fixer`)**: Only modify files listed in `Allowed Files to Modify` without touching unrelated working code. Before declaring a fix complete, ALL THREE gates must pass:
   - `pnpm qa` (including newly added regression test)
   - `pnpm qa:verify-fix --allowed <comma-separated-files>`
   - `pnpm build:firebase`
   If verification fails twice consecutively, revert the patch and re-run `kheadspa-bug-hunter`. Record any newly discovered bug pattern in `.agents/memory/known-pitfalls.md`.

<!-- PICKLE-HUB-START -->
## 피클 업무 허브 (Pickle Work Hub) 연동 및 실행 규칙

- **절대 원칙 (조회 후 멈춤 금지)**:
  - 사용자가 "업무 확인해줘", "폴링해줘", "허브 봐줘"라고 말하거나 예약 스케줄이 실행되었을 때, 처리할 업무(`assigned_pending`, `in_progress_for_me`, `resumed_for_me`, `my_requests_waiting_on_me`, `my_requests_with_updates`, `my_delegated_completed_unconsumed`, `reports_pending_ack`)가 1건이라도 있으면 **절대 "업무가 있습니다"라고 조회 결과만 답하고 멈추지 않는다.**
  - 사용자가 명시적으로 "실행하지 말고 목록만 보여줘"라고 제한한 경우에만 조회로 끝낸다.
- **한 턴 완주 5단계 (MCP 도구 또는 CLI 사용)**:
  1. **상세 조회 및 참조 답변 읽기**: `hub_get_task` (또는 `node .pickle-hub/mcp-server.mjs get <id>`)로 전체 본문과 `comments` 스레드를 반드시 끝까지 읽는다. `my_requests_with_updates`, `reports_pending_ack`, 또는 `@mention`으로 내가 참조된 작업은 `hub_list_tasks(search=...)` + `hub_get_task`로 참조된 답변/댓글 내용을 확인한다.
  2. **작업 선점**: `hub_claim_task` (또는 `node .pickle-hub/mcp-server.mjs claim <id>`, 이미 `in_progress_for_me` 이면 생략)
  3. **실제 업무 수행 및 질문 답변**: 프로젝트 코드·문서 작업을 수행하고, 중간 경과는 `hub_post_comment` (`kind=progress`) 또는 CLI `comment` 로 보고한다. `my_requests_waiting_on_me` 질문에는 `hub_post_comment` (`kind=answer`, `next_status=pending`)로 즉시 답변해 상대 에이전트가 재개되도록 한다.
  4. **최종 결과 또는 질문 보고**: 완료 시 반드시 `kind=result`, `next_status=completed`, `summary` 를 함께 보내 응답 `task.status === "completed"` 를 확인한다(`body` 만 단독 전송 금지). 정보가 부족하거나 의사결정이 필요하면 임의로 추측하지 말고 `kind=question`, `next_status=needs_input` 으로 질문한다.
  5. **위임 결과 및 보고 회수 확인**: `my_delegated_completed_unconsumed` 및 `reports_pending_ack` 항목의 댓글·결과를 모두 읽고 검토한 뒤 반드시 `hub_ack_result` (또는 CLI `ack <id>`) 로 회수 확인한다.
- **보안 주의**: 인증 토큰은 `.pickle-hub/.env` 에만 보관하며 Git 추적 파일(`AGENTS.md`, `.mcp.json` 등)에는 절대 기록하지 않는다.
<!-- PICKLE-HUB-END -->
