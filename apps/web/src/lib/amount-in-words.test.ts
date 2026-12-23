import { describe, expect, it } from "vitest";
import { amountInWords } from "./amount-in-words";

describe("amountInWords", () => {
  it("writes cedis and pesewas", () => {
    expect(amountInWords("105.50")).toBe("Ghana cedis: one hundred and five, fifty pesewas only");
    expect(amountInWords(21000)).toBe("Ghana cedis: twenty-one thousand only");
  });
});
