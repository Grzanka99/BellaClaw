import { describe, expect, test } from "bun:test";
import { EServerUrlProblem } from "../model/Account";
import { parseLoginLink, type TLoginLinkCheck } from "./ServerUrls";

// the login-link cases of Android's ServerUrlsTest
describe("ServerUrlsTest", () => {
  test("reads a login link and its pasted code", () => {
    const expected: TLoginLinkCheck = {
      kind: "valid",
      link: { serverUrl: "https://bella.example.com", token: "abc.DEF-_1" },
    };
    const link = "bellaclaw://login?server=https%3A%2F%2Fbella.example.com&token=abc.DEF-_1";

    expect(parseLoginLink(link, false)).toEqual(expected);
    expect(parseLoginLink(`  ${link}\n`, false)).toEqual(expected);
    expect(
      parseLoginLink("bellaclaw://login?token=abc.DEF-_1&server=https://bella.example.com/", false),
    ).toEqual(expected);
  });

  test("refuses another scheme or host", () => {
    for (const input of [
      "https://login?server=https%3A%2F%2Fbella.example.com&token=t",
      "bellaclaw://link?server=https%3A%2F%2Fbella.example.com&token=t",
      "bella claw",
      "bellaclaw://login?server=%zz&token=t",
    ]) {
      expect(parseLoginLink(input, false)).toEqual({
        kind: "invalid",
        problem: { kind: "notALoginLink" },
      });
    }
  });

  test("refuses a link with a missing part", () => {
    for (const input of [
      "bellaclaw://login",
      "bellaclaw://login?server=https%3A%2F%2Fbella.example.com",
      "bellaclaw://login?token=t",
      "bellaclaw://login?server=&token=t",
      "bellaclaw://login?server=https%3A%2F%2Fbella.example.com&token=",
    ]) {
      expect(parseLoginLink(input, false)).toEqual({
        kind: "invalid",
        problem: { kind: "incomplete" },
      });
    }
  });

  test("refuses a link whose server breaks the address rule", () => {
    const cleartext = "bellaclaw://login?server=http%3A%2F%2Fbella.example.com&token=t";

    expect(parseLoginLink(cleartext, false)).toEqual({
      kind: "invalid",
      problem: { kind: "badServer", problem: EServerUrlProblem.Cleartext },
    });
    expect(parseLoginLink(cleartext, true)).toEqual({
      kind: "valid",
      link: { serverUrl: "http://bella.example.com", token: "t" },
    });
    expect(parseLoginLink("bellaclaw://login?server=javascript%3Aalert(1)&token=t", true)).toEqual({
      kind: "invalid",
      problem: { kind: "badServer", problem: EServerUrlProblem.Invalid },
    });
  });
});
