import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkTestPolicy,
  exemptionReason,
  isTestFile,
  isUnitTestedSource,
  siblingTestPaths,
} from "./test-policy.ts";

const none = (): boolean => false;
const only =
  (...paths: string[]) =>
  (path: string): boolean =>
    paths.includes(path);

const rules = (input: Parameters<typeof checkTestPolicy>[0]): string[] =>
  checkTestPolicy(input).map((violation) => violation.rule);

describe("isUnitTestedSource", () => {
  it("requires tests for server, shared and library logic and the scripts", () => {
    assert.equal(
      isUnitTestedSource("src/server/auth/authentik-sign-in.ts"),
      true,
    );
    assert.equal(isUnitTestedSource("src/lib/auth-mode.ts"), true);
    assert.equal(isUnitTestedSource("scripts/ci/pr-policy.ts"), true);
    assert.equal(isUnitTestedSource("infra/gcp/database-url.ts"), true);
  });

  it("excludes tests, declarations, generated files, repositories, barrels, types and config", () => {
    for (const path of [
      "src/lib/auth-mode.test.ts",
      "src/env.d.ts",
      "src/routeTree.gen.ts",
      "src/server/auth/repositories/AuthRepository.ts",
      "src/server/features/index.ts",
      "src/server/features/types.ts",
      "src/shared/constants.ts",
      "vite.config.ts",
      "README.md",
    ]) {
      assert.equal(isUnitTestedSource(path), false, path);
    }
  });

  it("leaves routes and client components to end-to-end tests", () => {
    assert.equal(isUnitTestedSource("src/routes/_auth.sign-in.tsx"), false);
    assert.equal(
      isUnitTestedSource("src/client/features/auth/AuthentikSignIn.tsx"),
      false,
    );
  });
});

describe("siblingTestPaths", () => {
  it("names the test beside the file, allowing a .ts test for a .tsx component", () => {
    assert.deepEqual(siblingTestPaths("a/b/cost.ts"), ["a/b/cost.test.ts"]);
    assert.deepEqual(siblingTestPaths("a/b/nav.tsx"), [
      "a/b/nav.test.tsx",
      "a/b/nav.test.ts",
    ]);
  });
});

describe("isTestFile", () => {
  it("recognises unit and end-to-end test names", () => {
    assert.equal(isTestFile("a/cost.test.ts"), true);
    assert.equal(isTestFile("tests/app-navigation.spec.ts"), true);
    assert.equal(isTestFile("a/cost.ts"), false);
  });
});

describe("exemptionReason", () => {
  it("reads a stated reason", () => {
    assert.equal(
      exemptionReason(
        "text\nTest-Exemption: pure rename, behavior unchanged\n",
      ),
      "pure rename, behavior unchanged",
    );
  });

  it("rejects an empty or token reason", () => {
    assert.equal(exemptionReason("Test-Exemption:"), null);
    assert.equal(exemptionReason("Test-Exemption: n/a"), null);
    assert.equal(exemptionReason("no exemption here"), null);
  });
});

describe("checkTestPolicy", () => {
  const source = "src/lib/auth-mode.ts";
  const test = "src/lib/auth-mode.test.ts";

  it("passes when nothing testable changed", () => {
    assert.deepEqual(
      rules({
        changed: ["README.md", ".github/workflows/deploy.yaml"],
        exists: none,
        body: "",
      }),
      [],
    );
  });

  it("passes when a source file changes with its test", () => {
    assert.deepEqual(
      rules({ changed: [source, test], exists: only(test), body: "" }),
      [],
    );
  });

  it("fails when a changed source file has no test", () => {
    assert.deepEqual(rules({ changed: [source], exists: none, body: "" }), [
      "unit-test-per-file",
      "tests-change-with-code",
    ]);
  });

  it("accepts an existing test even if it was not touched, but still wants some test change", () => {
    assert.deepEqual(
      rules({ changed: [source], exists: only(test), body: "" }),
      ["tests-change-with-code"],
    );
  });

  it("is waived by an explicit, reasoned exemption", () => {
    const body =
      "Test-Exemption: behavior-preserving rename covered by existing suites";
    assert.deepEqual(rules({ changed: [source], exists: none, body }), []);
  });
});
