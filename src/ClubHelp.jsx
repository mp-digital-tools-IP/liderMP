import React, { useEffect, useRef, useState } from "react";
import { getHelpResults, helpSources } from "./clubHelpData.js";
import { getPractice } from "./helpPractice.js";
import helpStyles from "./club-help.css?inline";

function Practice({ questions }) {
  const [index, setIndex] = useState(0);
  const [selection, setSelection] = useState(null);
  const [checked, setChecked] = useState(false);
  const headingRef = useRef(null);
  const focusNext = useRef(false);
  const question = questions[index];
  const correct = checked && question.correct === selection;
  const last = index === questions.length - 1;

  useEffect(() => {
    if (focusNext.current) {
      headingRef.current?.focus();
      focusNext.current = false;
    }
  }, [index]);

  function move(next) {
    focusNext.current = true;
    setIndex(next);
    setSelection(null);
    setChecked(false);
  }

  return (
    <details className="club-help-practice">
      <summary>Потренироваться на примере</summary>
      <p>Учебная ситуация. Ответы видны только вам.</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (selection !== null) setChecked(true);
        }}
      >
        <fieldset>
          <legend ref={headingRef} tabIndex={-1}>
            {index + 1} из {questions.length}. {question.prompt}
          </legend>
          {question.options.map((option, i) => (
            <label key={option}>
              <input
                type="radio"
                name="answer"
                checked={selection === i}
                disabled={correct}
                onChange={() => {
                  setSelection(i);
                  setChecked(false);
                }}
              />
              <span>{option}</span>
            </label>
          ))}
        </fieldset>
        <p role="status">
          {checked &&
            (correct
              ? "Верно. " + question.feedback
              : "Попробуйте ещё раз. " + question.feedback)}
        </p>
        {correct ? (
          <button
            className="secondary"
            type="button"
            onClick={() => move(last ? 0 : index + 1)}
          >
            {last ? "Пройти ещё раз" : "Следующая ситуация"}
          </button>
        ) : (
          <button
            className="secondary"
            type="submit"
            disabled={selection === null}
          >
            Проверить ответ
          </button>
        )}
      </form>
    </details>
  );
}

function Guide({ guide, go }) {
  const practice = getPractice(guide.id);
  return (
    <details className="club-help-entry">
      <summary>{guide.title}</summary>
      <div className="club-help-body">
        <p>{guide.lead}</p>
        <ol className="club-help-steps">
          {guide.steps.map(([title, instruction]) => (
            <li key={title}>
              <strong>{title}</strong>
              <p>{instruction}</p>
            </li>
          ))}
        </ol>
        {guide.example && (
          <div className="club-help-example">
            <strong>{guide.example[0]}</strong>
            <p>{guide.example[1]}</p>
          </div>
        )}
        <div className="club-help-actions">
          {guide.actions.map(([tab, label]) => (
            <button
              type="button"
              className="secondary"
              key={tab}
              onClick={() => go(tab)}
            >
              {label}
            </button>
          ))}
        </div>
        {guide.source && (
          <a className="club-help-source" href={helpSources[guide.source].url}>
            {helpSources[guide.source].label}
          </a>
        )}
        {practice.length > 0 && <Practice questions={practice} />}
      </div>
    </details>
  );
}

export default function ClubHelp({ role, go }) {
  const [query, setQuery] = useState("");
  const inputRef = useRef(null);
  const { guides, questions } = getHelpResults(role, query);
  const hasQuery = Boolean(query.trim());

  function clearSearch() {
    setQuery("");
    inputRef.current?.focus();
  }

  return (
    <section className="club-help" aria-label="Помощь по Клубу">
      <style>{helpStyles}</style>
      <h2>Помощь по Клубу</h2>
      <div
        className="club-help-search"
        role="search"
        aria-label="Поиск по помощи"
      >
        <label>
          <span>Найти инструкцию</span>
          <input
            ref={inputRef}
            type="search"
            aria-label="Найти инструкцию"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {hasQuery && (
          <button type="button" className="secondary" onClick={clearSearch}>
            Очистить поиск
          </button>
        )}
      </div>
      <p className="club-help-count" role="status">
        {hasQuery &&
          (guides.length + questions.length > 0
            ? `Найдено материалов — ${guides.length + questions.length}`
            : "Совпадений нет. Попробуйте другое слово.")}
      </p>
      {guides.length > 0 && (
        <section className="club-help-group" aria-label="Инструкции">
          <h3>Инструкции</h3>
          {guides.map((guide) => (
            <Guide key={guide.id} guide={guide} go={go} />
          ))}
        </section>
      )}
      {questions.length > 0 && (
        <section className="club-help-group" aria-label="Частые вопросы">
          <h3>Частые вопросы</h3>
          {questions.map(({ question, answer }) => (
            <details className="club-help-entry" key={question}>
              <summary>{question}</summary>
              <div className="club-help-body">
                <p>{answer}</p>
              </div>
            </details>
          ))}
        </section>
      )}
    </section>
  );
}
