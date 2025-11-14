const fs = require("fs").promises;
const path = require("path");
const semver = require("semver");
const ora = require("ora");
const lockfileParser = require("./lockfile-parser");
const utils = require("./utils");

class DependencyAnalyzer {
  constructor(projectPath, options = {}) {
    this.projectPath = projectPath;
    this.options = options;
    this.packageJson = null;
    this.lockfile = null;
    this.manager = options.manager || "auto";
    this.config = null;
  }

  async analyze() {
    const spinner = ora("Analyzing dependencies...").start();

    try {
      this.config = await utils.loadConfig(this.projectPath);

      await this.loadPackageJson();

      await this.detectAndLoadLockfile();

      const tree = await this.buildDependencyTree();

      const conflicts = await this.detectConflicts(tree);

      const peerConflicts = await this.detectPeerConflicts(tree);

      spinner.succeed("Analysis complete");

      return {
        projectPath: this.projectPath,
        manager: this.manager,
        packageJson: this.packageJson,
        config: this.config,
        tree,
        conflicts: [...conflicts, ...peerConflicts],
        stats: this.calculateStats(tree, conflicts, peerConflicts),
      };
    } catch (error) {
      spinner.fail("Analysis failed");
      throw error;
    }
  }

  async loadPackageJson() {
    const pkgPath = path.join(this.projectPath, "package.json");
    this.packageJson = await utils.readJsonFile(pkgPath);
  }

  async detectAndLoadLockfile() {
    const lockfiles = [
      { name: "package-lock.json", manager: "npm" },
      { name: "yarn.lock", manager: "yarn" },
      { name: "pnpm-lock.yaml", manager: "pnpm" },
    ];

    for (const { name, manager } of lockfiles) {
      const lockPath = path.join(this.projectPath, name);

      if (await utils.fileExists(lockPath)) {
        const content = await fs.readFile(lockPath, "utf8");

        if (this.manager === "auto") {
          this.manager = manager;
        }

        if (manager === "npm") {
          this.lockfile = lockfileParser.parseNpmLockfile(content);
        } else if (manager === "yarn") {
          this.lockfile = lockfileParser.parseYarnLockfile(content);
        } else if (manager === "pnpm") {
          this.lockfile = lockfileParser.parsePnpmLockfile(content);
        }

        return;
      }
    }

    throw new Error(
      "No lockfile found (package-lock.json, yarn.lock, or pnpm-lock.yaml)"
    );
  }

  async buildDependencyTree() {
    const tree = {
      name: this.packageJson.name || "root",
      version: this.packageJson.version || "0.0.0",
      dependencies: {},
      devDependencies: {},
    };

    if (this.packageJson.dependencies) {
      await this.processDependencies(
        this.packageJson.dependencies,
        tree.dependencies,
        false
      );
    }

    if (this.packageJson.devDependencies) {
      await this.processDependencies(
        this.packageJson.devDependencies,
        tree.devDependencies,
        true
      );
    }

    return tree;
  }

  async processDependencies(deps, target, isDev) {
    for (const [name, versionRange] of Object.entries(deps)) {
      const installedVersions = this.getInstalledVersions(name);

      target[name] = {
        requested: versionRange,
        installed: installedVersions,
        isDev,
        transitive: [],
      };

      if (installedVersions.length > 0) {
        const version = installedVersions[0];
        const transitive = this.getTransitiveDependencies(name, version);
        target[name].transitive = transitive;
      }
    }
  }

  getInstalledVersions(packageName) {
    return lockfileParser.getPackageVersions(this.lockfile, packageName);
  }

  getTransitiveDependencies(packageName, version) {
    const deps = lockfileParser.getPackageDependencies(
      this.lockfile,
      packageName,
      version
    );
    return Object.keys(deps);
  }

  async detectConflicts(tree) {
    const conflicts = [];
    const versionMap = new Map();

    const collectVersions = (deps) => {
      for (const [name, info] of Object.entries(deps)) {
        if (utils.shouldIgnorePackage(name, this.config)) {
          continue;
        }

        if (!versionMap.has(name)) {
          versionMap.set(name, []);
        }

        const versions = versionMap.get(name);
        versions.push({
          requested: info.requested,
          installed: info.installed,
          isDev: info.isDev,
        });
      }
    };

    collectVersions(tree.dependencies);
    collectVersions(tree.devDependencies);

    for (const [name, versionInfos] of versionMap.entries()) {
      const installedVersions = new Set();

      versionInfos.forEach((info) => {
        info.installed.forEach((v) => installedVersions.add(v));
      });

      if (installedVersions.size > 1) {
        const versions = Array.from(installedVersions);
        const satisfiesAll = this.checkSemverCompatibility(
          versionInfos.map((v) => v.requested),
          versions
        );

        const configRule = utils.getPackageRule(name, this.config);

        const majorVersions = new Set(
          versions.map((v) => semver.major(v)).filter((m) => m !== null)
        );
        const hasBreakingVersions = majorVersions.size > 1;

        const parentPackages = this.findParentPackages(name, tree);

        conflicts.push({
          type: "version",
          package: name,
          severity: satisfiesAll ? "low" : "high",
          installedVersions: versions,
          requestedRanges: versionInfos.map((v) => v.requested),
          description: `Multiple versions of ${name} installed: ${versions.join(
            ", "
          )}`,
          suggestion: await this.suggestResolution(
            name,
            versionInfos,
            versions,
            configRule,
            hasBreakingVersions,
            parentPackages
          ),
        });
      }
    }

    return conflicts;
  }

  checkSemverCompatibility(requestedRanges, installedVersions) {
    return requestedRanges.every((range) => {
      return installedVersions.some((version) => {
        try {
          return semver.satisfies(version, range);
        } catch {
          return false;
        }
      });
    });
  }

  async suggestResolution(
    packageName,
    versionInfos,
    installedVersions,
    configRule = null,
    hasBreakingVersions = false,
    parentPackages = []
  ) {
    // If there's a config rule, prioritize it
    if (configRule) {
      return {
        action: "upgrade",
        version: configRule,
        reason: `Use ${configRule} as specified in config`,
      };
    }

    const sorted = installedVersions.sort(semver.rcompare);
    const latest = sorted[0];

    // If multiple major versions exist, suggest updating parent dependencies
    if (hasBreakingVersions) {
      const majors = Array.from(
        new Set(installedVersions.map((v) => semver.major(v)))
      ).sort((a, b) => b - a);

      const targetMajor = Math.max(...majors);
      const oldMajor = Math.min(...majors);

      let reason = `Incompatible major versions (v${majors.join(", v")}).`;

      if (parentPackages.length > 0) {
        // Filter to only direct dependencies - users can only update those
        const directParents = parentPackages.filter((p) => p.isDirect);
        const parentsToSuggest =
          directParents.length > 0 ? directParents : parentPackages.slice(0, 3);

        // Try to find exact compatible versions using npm registry
        const suggestions = [];

        for (const parent of parentsToSuggest) {
          try {
            const currentMajor = semver.major(parent.currentVersion);

            // If parent is old, find compatible version
            if (currentMajor < targetMajor) {
              // Only query npm for direct dependencies
              if (parent.isDirect) {
                const compatibleVersion =
                  await this.findCompatibleParentVersion(
                    parent,
                    packageName,
                    targetMajor
                  );

                if (compatibleVersion) {
                  // Found exact version via npm registry
                  const suggestion = `${parent.name}@${parent.currentVersion} → ${compatibleVersion}`;
                  if (parent.viaPackage) {
                    suggestions.push(
                      `${suggestion} (updates ${parent.viaPackage})`
                    );
                  } else {
                    suggestions.push(suggestion);
                  }
                } else {
                  // Fall back to heuristic
                  const suggestion = `${parent.name}@${currentMajor}.x → ${
                    currentMajor + 1
                  }.x+ (estimate)`;
                  if (parent.viaPackage) {
                    suggestions.push(
                      `${suggestion} (updates ${parent.viaPackage})`
                    );
                  } else {
                    suggestions.push(suggestion);
                  }
                }
              } else {
                // Transitive dependency - just mention it needs updating
                suggestions.push(`${parent.name} (via transitive deps)`);
              }
            } else {
              suggestions.push(`${parent.name}`);
            }
          } catch {
            suggestions.push(`${parent.name}`);
          }
        }

        reason += ` Update: ${suggestions.join(", ")}`;
      } else {
        // No parent packages found - transitive dependencies from unknown sources
        reason += ` Upgrade ${packageName} to v${targetMajor} (${latest}) or check 'npm ls ${packageName}' to find which packages need v${oldMajor}`;
      }

      return {
        action: "update-parent",
        version: latest,
        reason,
      };
    }

    // Check if latest satisfies all ranges
    const satisfiesAll = versionInfos.every((info) => {
      try {
        return semver.satisfies(latest, info.requested);
      } catch {
        return false;
      }
    });

    if (satisfiesAll) {
      return {
        action: "upgrade",
        version: latest,
        reason: `Use ${latest} which satisfies all requirements`,
      };
    }

    // Find compatible version
    for (const version of sorted) {
      const compatible = versionInfos.every((info) => {
        try {
          return semver.satisfies(version, info.requested);
        } catch {
          return false;
        }
      });

      if (compatible) {
        return {
          action: "pin",
          version,
          reason: `Pin to ${version} which satisfies all requirements`,
        };
      }
    }

    return {
      action: "manual",
      version: null,
      reason: "Manual resolution required - no compatible version found",
    };
  }

  async detectPeerConflicts(tree) {
    const peerConflicts = [];

    // Check peer dependencies
    const checkPeers = (deps) => {
      for (const [name, info] of Object.entries(deps)) {
        if (info.installed.length > 0) {
          const peerDeps = this.getPeerDependencies(name, info.installed[0]);

          for (const [peerName, peerRange] of Object.entries(peerDeps)) {
            const installedPeer = this.getInstalledVersions(peerName);

            if (installedPeer.length === 0) {
              peerConflicts.push({
                type: "peer",
                package: name,
                severity: "medium",
                peerPackage: peerName,
                requiredRange: peerRange,
                installedVersion: null,
                description: `${name} requires peer ${peerName}@${peerRange} but it's not installed`,
                suggestion: {
                  action: "install",
                  package: peerName,
                  version: peerRange,
                },
              });
            } else {
              const compatible = installedPeer.some((v) => {
                try {
                  return semver.satisfies(v, peerRange);
                } catch {
                  return false;
                }
              });

              if (!compatible) {
                peerConflicts.push({
                  type: "peer",
                  package: name,
                  severity: "high",
                  peerPackage: peerName,
                  requiredRange: peerRange,
                  installedVersion: installedPeer[0],
                  description: `${name} requires peer ${peerName}@${peerRange} but ${installedPeer[0]} is installed`,
                  suggestion: {
                    action: "upgrade",
                    package: peerName,
                    version: peerRange,
                  },
                });
              }
            }
          }
        }
      }
    };

    checkPeers(tree.dependencies);
    checkPeers(tree.devDependencies);

    return peerConflicts;
  }

  findParentPackages(packageName, tree) {
    const parents = [];
    const seen = new Set();

    // First check shallow transitive dependencies
    const checkDeps = (deps) => {
      for (const [name, info] of Object.entries(deps)) {
        if (info.transitive && info.transitive.includes(packageName)) {
          if (!seen.has(name)) {
            seen.add(name);
            parents.push({
              name,
              currentVersion: info.installed[0] || "unknown",
              requested: info.requested,
              isDirect: true,
            });
          }
        }
      }
    };

    checkDeps(tree.dependencies);
    checkDeps(tree.devDependencies);

    // If no parents found, search the entire lockfile for any package that depends on it
    if (parents.length === 0 && this.lockfile) {
      const transitiveParents = [];

      for (const [pkgName, versions] of this.lockfile.packages.entries()) {
        if (pkgName === packageName) continue;

        for (const versionInfo of versions) {
          const deps = versionInfo.dependencies || {};

          if (deps[packageName]) {
            if (!seen.has(pkgName)) {
              seen.add(pkgName);

              const directDep =
                tree.dependencies[pkgName] || tree.devDependencies[pkgName];

              const parentInfo = {
                name: pkgName,
                currentVersion: versionInfo.version,
                requested: directDep ? directDep.requested : deps[packageName],
                isDirect: !!directDep,
              };

              if (directDep) {
                parents.push(parentInfo);
              } else {
                transitiveParents.push(parentInfo);
              }
            }
            break;
          }
        }
      }

      if (parents.length === 0 && transitiveParents.length > 0) {
        // For each transitive parent, find which direct dependency depends on it
        for (const transParent of transitiveParents) {
          const directAncestor = this.findDirectAncestor(
            transParent.name,
            tree
          );

          if (directAncestor && !seen.has(directAncestor.name)) {
            seen.add(directAncestor.name);
            parents.push({
              ...directAncestor,
              viaPackage: transParent.name,
            });
          }
        }

        if (parents.length === 0) {
          parents.push(...transitiveParents.slice(0, 3)); // Limit to 3
        }
      }
    }

    return parents;
  }

  findDirectAncestor(transitivePkg, tree) {
    const allDirectDeps = {
      ...tree.dependencies,
      ...tree.devDependencies,
    };

    for (const [directName, directInfo] of Object.entries(allDirectDeps)) {
      if (
        directInfo.transitive &&
        directInfo.transitive.includes(transitivePkg)
      ) {
        return {
          name: directName,
          currentVersion: directInfo.installed[0] || "unknown",
          requested: directInfo.requested,
          isDirect: true,
        };
      }

      if (
        directInfo.installed &&
        directInfo.installed.length > 0 &&
        this.lockfile
      ) {
        const hasTransitive = this.checkIfDependsOn(
          directName,
          directInfo.installed[0],
          transitivePkg,
          new Set()
        );

        if (hasTransitive) {
          return {
            name: directName,
            currentVersion: directInfo.installed[0],
            requested: directInfo.requested,
            isDirect: true,
          };
        }
      }
    }

    return null;
  }

  checkIfDependsOn(pkgName, version, targetPkg, visited) {
    const key = `${pkgName}@${version}`;
    if (visited.has(key)) return false;
    visited.add(key);

    const deps = lockfileParser.getPackageDependencies(
      this.lockfile,
      pkgName,
      version
    );

    // Direct dependency check
    if (deps[targetPkg]) return true;

    // Check transitive dependencies
    if (visited.size >= 20) return false;

    for (const [depName] of Object.entries(deps)) {
      const depVersions = lockfileParser.getPackageVersions(
        this.lockfile,
        depName
      );
      if (depVersions.length > 0) {
        if (
          this.checkIfDependsOn(depName, depVersions[0], targetPkg, visited)
        ) {
          return true;
        }
      }
    }

    return false;
  }

  async findCompatibleParentVersion(
    parentPackage,
    conflictingPackage,
    targetMajor
  ) {
    const { execSync } = require("child_process");

    try {
      // Get all available versions of parent package
      const versionsOutput = execSync(
        `npm view ${parentPackage.name} versions --json`,
        { encoding: "utf8", timeout: 5000, stdio: ["pipe", "pipe", "ignore"] }
      );
      const allVersions = JSON.parse(versionsOutput);

      // Filter versions >= current version
      const candidateVersions = allVersions.filter((v) => {
        try {
          return semver.gte(v, parentPackage.currentVersion);
        } catch {
          return false;
        }
      });

      // For each candidate, check what version of conflicting package it needs
      const versionsToCheck = candidateVersions.slice(0, 10);

      for (const version of versionsToCheck) {
        try {
          const depsOutput = execSync(
            `npm view ${parentPackage.name}@${version} dependencies --json`,
            {
              encoding: "utf8",
              timeout: 3000,
              stdio: ["pipe", "pipe", "ignore"],
            }
          );

          const deps = JSON.parse(depsOutput);

          // Check if this version requires the target major version
          if (deps && deps[conflictingPackage]) {
            const requiredRange = deps[conflictingPackage];

            const rangeMajor = semver.major(semver.minVersion(requiredRange));

            if (rangeMajor >= targetMajor) {
              return version;
            }
          }
        } catch (queryError) {
          // Skip versions that fail to query (timeout, network error, etc)
          continue;
        }
      }
    } catch (error) {
      // If npm view fails (rate limit, offline, network error, timeout, etc)
      return null;
    }

    return null;
  }

  getPeerDependencies(packageName, version) {
    return lockfileParser.getPackagePeerDependencies(
      this.lockfile,
      packageName,
      version
    );
  }

  calculateStats(tree, conflicts, peerConflicts) {
    const allDeps = { ...tree.dependencies, ...tree.devDependencies };
    const totalPackages = Object.keys(allDeps).length;

    const allConflicts = [...conflicts, ...peerConflicts];

    return {
      totalPackages,
      totalConflicts: allConflicts.length,
      versionConflicts: conflicts.length,
      peerConflicts: peerConflicts.length,
      severity: {
        high: allConflicts.filter((c) => c.severity === "high").length,
        medium: allConflicts.filter((c) => c.severity === "medium").length,
        low: allConflicts.filter((c) => c.severity === "low").length,
      },
    };
  }
}

module.exports = DependencyAnalyzer;
