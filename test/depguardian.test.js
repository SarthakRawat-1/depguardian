const assert = require("assert");
const path = require("path");
const lockfileParser = require("../lib/lockfile-parser");
const utils = require("../lib/utils");
const { analyze } = require("../index");

describe("DepGuardian Tests", () => {
  describe("Lockfile Parsing", () => {
    it("should parse npm lockfile", () => {
      const content = JSON.stringify({
        lockfileVersion: 2,
        packages: {
          "node_modules/lodash": { version: "4.17.21" },
          "node_modules/@babel/core": { version: "7.20.0" },
        },
      });
      const result = lockfileParser.parseNpmLockfile(content);
      assert.strictEqual(result.packages.has("lodash"), true);
      assert.strictEqual(result.packages.has("@babel/core"), true);
    });

    it("should parse yarn lockfile", () => {
      const content = `lodash@^4.17.20:\n  version "4.17.21"`;
      const result = lockfileParser.parseYarnLockfile(content);
      assert.strictEqual(result.packages.has("lodash"), true);
    });

    it("should parse pnpm lockfile", () => {
      const content = `lockfileVersion: '6.0'\npackages:\n  /lodash@4.17.21:\n    version: 4.17.21`;
      const result = lockfileParser.parsePnpmLockfile(content);
      assert.strictEqual(result.packages.has("lodash"), true);
    });
  });

  describe("Semver Operations", () => {
    it("should validate version ranges", () => {
      assert.strictEqual(
        lockfileParser.satisfiesRange("1.2.3", "^1.0.0"),
        true
      );
      assert.strictEqual(
        lockfileParser.satisfiesRange("2.0.0", "^1.0.0"),
        false
      );
    });

    it("should find best matching version", () => {
      assert.strictEqual(
        lockfileParser.findBestMatch(["1.0.0", "1.5.0"], "^1.0.0"),
        "1.5.0"
      );
    });
  });

  describe("Configuration", () => {
    it("should provide default config", () => {
      const config = utils.getDefaultConfig();
      assert.strictEqual(config.severity, "medium");
    });

    it("should handle package rules", () => {
      const config = { ignore: ["test"], rules: { react: "^18.0.0" } };
      assert.strictEqual(utils.shouldIgnorePackage("test", config), true);
      assert.strictEqual(utils.getPackageRule("react", config), "^18.0.0");
    });
  });

  describe("End-to-End Analysis", () => {
    it("should detect conflicts in npm project", async () => {
      const result = await analyze(
        path.join(__dirname, "fixtures/conflict-project")
      );
      assert.strictEqual(result.manager, "npm");
      assert.ok(result.conflicts.length > 0);
      const reactConflict = result.conflicts.find((c) => c.package === "react");
      assert.ok(reactConflict);
      assert.ok(reactConflict.installedVersions.includes("18.2.0"));
      assert.ok(reactConflict.installedVersions.includes("17.0.2"));
    });

    it("should detect conflicts in yarn project", async () => {
      const result = await analyze(
        path.join(__dirname, "fixtures/yarn-conflict")
      );
      assert.strictEqual(result.manager, "yarn");
      assert.ok(result.conflicts.length > 0);
      const reactConflict = result.conflicts.find((c) => c.package === "react");
      assert.ok(reactConflict);
      assert.ok(reactConflict.installedVersions.includes("18.2.0"));
      assert.ok(reactConflict.installedVersions.includes("17.0.2"));
    });

    it("should detect conflicts in pnpm project", async () => {
      const result = await analyze(
        path.join(__dirname, "fixtures/pnpm-project")
      );
      assert.strictEqual(result.manager, "pnpm");
      assert.ok(result.conflicts.length > 0);
      const reactConflict = result.conflicts.find((c) => c.package === "react");
      assert.ok(reactConflict);
      assert.ok(reactConflict.installedVersions.includes("18.2.0"));
      assert.ok(reactConflict.installedVersions.includes("17.0.2"));
    });

    it("should handle errors gracefully", async () => {
      try {
        await analyze("/non/existent/path");
        assert.fail("Should throw error");
      } catch (error) {
        assert.ok(error instanceof Error);
      }
    });
  });
});
