// Runs hooks, and components that show nothing, with the real React and without
// a browser. For what a component shows, use `renderToStaticMarkup`; for what it
// does when something in it is used, `renderComponent` and `propsOf`.
import { act, createElement, isValidElement, type ComponentProps, type ElementType, type ReactElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { vi } from "vitest";

/** As much of a page as React and our hooks touch when nothing is drawn. */
function fakePage(cookie: string) {
  const page = Object.assign(new EventTarget(), { nodeType: 9, visibilityState: "visible", activeElement: null, cookie });
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", globalThis);
  const events = new EventTarget();
  for (const name of ["addEventListener", "removeEventListener", "dispatchEvent"] as const) {
    vi.stubGlobal(name, events[name].bind(events));
  }
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("HTMLIFrameElement", class {});
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  return page;
}

/** Renders what `node` returns, and again with every `render()`. */
export async function mount(node: () => ReactNode, { cookie = "" } = {}) {
  const page = fakePage(cookie);
  const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: "DIV", ownerDocument: page });
  const root = createRoot(container as unknown as Element);
  const render = () => act(async () => root.render(node()));
  await render();
  return { render, unmount: () => act(async () => root.unmount()), page };
}

/** The hook's latest result is always in `result.current`. */
export async function renderHook<Result>(hook: () => Result) {
  const result = {} as { current: Result };
  function Host() {
    result.current = hook();
    return null;
  }
  return { result, ...(await mount(() => createElement(Host))) };
}

/** Runs one component, without those in it. What it returns is in `result.current`. */
export const renderComponent = ({ type, props }: ReactElement) =>
  renderHook(() => (type as (props: unknown) => ReactNode)(props));

/** The props of the first `type` in what a component returned. */
export function propsOf<Type extends ElementType>(type: Type, tree: ReactNode): ComponentProps<Type> {
  const find = (node: ReactNode): unknown => {
    if (Array.isArray(node)) return node.reduce((found, child) => found ?? find(child), undefined);
    if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
    return node.type === type ? node.props : find(node.props.children);
  };
  const props = find(tree);
  if (!props) throw new Error(`Nothing like that is shown: ${String(type)}`);
  return props as ComponentProps<Type>;
}

/** `localStorage` or `sessionStorage` for one test. */
export function fakeStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
}
