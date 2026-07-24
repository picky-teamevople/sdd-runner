"use client";

import { useState, type FormEvent } from "react";

export interface IdeaInputFormProps {
  disabled: boolean; // isRunning일 때 true -> 입력/버튼 비활성화
  validationMessage: string | null;
  onSubmit: (idea: string) => void;
}

export default function IdeaInputForm(props: IdeaInputFormProps) {
  const { disabled, validationMessage, onSubmit } = props;
  const [idea, setIdea] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    onSubmit(idea);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <label htmlFor="idea-input" className="text-sm font-medium text-gray-700">
        아이디어를 한 줄로 입력하세요
      </label>
      <div className="flex gap-2">
        <input
          id="idea-input"
          type="text"
          value={idea}
          onChange={(event) => setIdea(event.target.value)}
          disabled={disabled}
          placeholder="예: 할 일을 음성으로 등록하는 앱"
          className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-100 disabled:text-gray-400"
          aria-invalid={validationMessage ? true : undefined}
          aria-describedby={
            validationMessage ? "idea-validation-message" : undefined
          }
        />
        <button
          type="submit"
          disabled={disabled}
          className="whitespace-nowrap rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300"
        >
          {disabled ? "실행 중..." : "실행"}
        </button>
      </div>
      {validationMessage ? (
        <p
          id="idea-validation-message"
          role="alert"
          className="text-sm text-red-600"
        >
          {validationMessage}
        </p>
      ) : null}
    </form>
  );
}
