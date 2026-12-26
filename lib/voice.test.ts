import { describe, expect, it } from "vitest";
import { countAborts, countFailures, parseCommand, recognitionLang } from "../components/cook/voice";

describe("cook mode voice commands", () => {
  it("understands Bulgarian", () => {
    expect(parseCommand("Напред")).toBe("next");
    expect(parseCommand("следващата стъпка")).toBe("next");
    expect(parseCommand("назад")).toBe("back");
    expect(parseCommand("повтори")).toBe("repeat");
    expect(parseCommand("пусни таймер")).toBe("timer");
    expect(parseCommand("покажи съставките")).toBe("ingredients");
    expect(parseCommand("спри да слушаш")).toBe("stop");
  });

  it("keeps the English commands", () => {
    expect(parseCommand("next")).toBe("next");
    expect(parseCommand("go back")).toBe("back");
    expect(parseCommand("say again")).toBe("repeat");
    expect(parseCommand("start timer")).toBe("timer");
    expect(parseCommand("stop listening")).toBe("stop");
  });

  it("ignores everything else", () => {
    expect(parseCommand("колко сол")).toBeNull();
    expect(parseCommand("")).toBeNull();
  });

  it("listens in Bulgarian when the browser lists it", () => {
    expect(recognitionLang(["en-US", "bg"], "en-US")).toBe("bg-BG");
    expect(recognitionLang(["en-GB"], "en-GB")).toBe("en-GB");
    expect(recognitionLang([], "")).toBe("bg-BG");
  });
});

describe("voice control that keeps failing", () => {
  const after = (...errors: string[]) => errors.reduce(countFailures, 0);

  it("counts errors that don't pass by themselves", () => {
    expect(after("network", "network", "language-not-supported")).toBe(3);
  });

  it("doesn't count silence and interruptions", () => {
    expect(after("no-speech", "aborted", "no-speech")).toBe(0);
    expect(after("network", "aborted", "network")).toBe(2);
    // Silence was listened to, so the connection is fine again
    expect(after("network", "no-speech", "network")).toBe(1);
  });

  it("counts interruptions apart, as long as nothing else happens", () => {
    expect(["aborted", "aborted", "aborted"].reduce(countAborts, 0)).toBe(3);
    expect(["aborted", "no-speech", "aborted"].reduce(countAborts, 0)).toBe(1);
  });
});
