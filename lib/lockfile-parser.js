const semver = require("semver");

function addPackageToMap(packages, name, info) {
  if (!packages.has(name)) {
    packages.set(name, []);
  }
  packages.get(name).push(info);
}

function createPackageInfo(info) {
  return {
    version: info.version,
    resolved: info.resolved,
    integrity: info.integrity,
    dependencies: info.dependencies || {},
    devDependencies: info.devDependencies || {},
    peerDependencies: info.peerDependencies || {},
    optional: info.optional || false,
  };
}

function parseNpmLockfile(content) {
  try {
    const lockfile = JSON.parse(content);
    const packages = new Map();

    if (lockfile.packages) {
      for (const [pkgPath, info] of Object.entries(lockfile.packages)) {
        if (pkgPath === "") continue;
        const name = extractPackageName(pkgPath);
        if (name) addPackageToMap(packages, name, createPackageInfo(info));
      }
    }

    if (lockfile.dependencies && !lockfile.packages) {
      parseLockfileV1Dependencies(lockfile.dependencies, packages);
    }

    return { version: lockfile.lockfileVersion || 1, packages };
  } catch (error) {
    throw new Error(`Failed to parse npm lockfile: ${error.message}`);
  }
}

function parseLockfileV1Dependencies(dependencies, packages, depth = 0) {
  if (depth >= 100) return;

  for (const [name, info] of Object.entries(dependencies)) {
    addPackageToMap(packages, name, createPackageInfo(info));
    if (info.dependencies) {
      parseLockfileV1Dependencies(info.dependencies, packages, depth + 1);
    }
  }
}

function extractPackageName(pkgPath) {
  const parts = pkgPath.split("node_modules/");
  if (parts.length < 2) return null;

  const lastPart = parts[parts.length - 1];

  // Handle scoped packages (@scope/package)
  if (lastPart.startsWith("@")) {
    const scopedParts = lastPart.split("/");
    if (scopedParts.length >= 2) {
      return `${scopedParts[0]}/${scopedParts[1]}`;
    }
  }

  return lastPart.split("/")[0];
}

function parseYarnLockfile(content) {
  const packages = new Map();
  const lines = content.split("\n");
  let currentPackage = null;
  let currentInfo = {};
  let indentLevel = 0;

  const savePackage = () => {
    if (currentPackage && currentInfo.version) {
      addPackageToMap(packages, currentPackage, currentInfo);
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const indent = line.search(/\S/);

    if (indent === 0 && trimmed.endsWith(":")) {
      savePackage();
      const match =
        trimmed.match(/^"?(.+?)@(.+?)"?:$/) || trimmed.match(/^"?([^@]+)"?:$/);
      if (match) {
        currentPackage = match[1].replace(/"/g, "");
        currentInfo = { dependencies: {}, peerDependencies: {} };
        indentLevel = 0;
      }
    } else if (indent > 0 && currentPackage) {
      if (trimmed.startsWith("version ")) {
        currentInfo.version = trimmed.split(" ")[1].replace(/"/g, "");
      } else if (trimmed.startsWith("resolved ")) {
        currentInfo.resolved = trimmed.split(" ")[1].replace(/"/g, "");
      } else if (trimmed.startsWith("integrity ")) {
        currentInfo.integrity = trimmed.split(" ")[1].replace(/"/g, "");
      } else if (trimmed === "dependencies:") {
        indentLevel = 1;
      } else if (trimmed === "peerDependencies:") {
        indentLevel = 2;
      } else if (indentLevel && trimmed.includes(" ")) {
        const [name, ver] = trimmed.split(" ");
        const target = indentLevel === 1 ? "dependencies" : "peerDependencies";
        currentInfo[target][name] = ver.replace(/"/g, "");
      }
    }
  }

  savePackage();
  return { version: 1, packages };
}

function findPackageInfo(lockfile, packageName, version) {
  const infos = lockfile.packages.get(packageName);
  return infos ? infos.find((p) => p.version === version) : null;
}

function getPackageVersions(lockfile, packageName) {
  const infos = lockfile.packages.get(packageName);
  return infos ? infos.map((info) => info.version) : [];
}

function getPackageDependencies(lockfile, packageName, version) {
  const info = findPackageInfo(lockfile, packageName, version);
  return info ? info.dependencies : {};
}

function getPackagePeerDependencies(lockfile, packageName, version) {
  const info = findPackageInfo(lockfile, packageName, version);
  return info ? info.peerDependencies : {};
}

function safeSemver(fn, fallback) {
  return (...args) => {
    try {
      return fn(...args);
    } catch {
      return fallback;
    }
  };
}

const satisfiesRange = safeSemver((v, r) => semver.satisfies(v, r), false);
const findBestMatch = safeSemver((vs, r) => semver.maxSatisfying(vs, r), null);

function parsePnpmPackagePath(path) {
  if (path.startsWith("@")) {
    const parts = path.match(/^(@[^/]+\/[^@]+)@(.+)/);
    return parts ? { name: parts[1], version: parts[2].split("/")[0] } : null;
  }
  const lastAt = path.lastIndexOf("@");
  return lastAt > 0
    ? {
        name: path.substring(0, lastAt),
        version: path.substring(lastAt + 1).split("/")[0],
      }
    : null;
}

function parsePnpmDeps(lines, startIdx, target) {
  let i = startIdx + 1;
  while (i < lines.length && lines[i].startsWith("      ")) {
    const match = lines[i].trim().match(/^['"]?([^'"]+?)['"]?:\s*(.+)/);
    if (match) target[match[1]] = match[2].replace(/['"]/g, "").trim();
    i++;
  }
}

function parsePnpmLockfile(content) {
  const packages = new Map();
  try {
    const lines = content.split("\n");
    let inPackages = false;
    let current = null;
    let info = {};

    const save = () => {
      if (current && info.version) addPackageToMap(packages, current, info);
    };

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();

      if (trimmed === "packages:") {
        inPackages = true;
        continue;
      }
      if (!inPackages) continue;

      if (lines[i].startsWith("  /") || lines[i].startsWith("  '")) {
        save();
        const match = lines[i].match(/^\s+['"]?\/(.+?)['"]?:/);
        if (match) {
          const parsed = parsePnpmPackagePath(match[1]);
          if (parsed) {
            current = parsed.name;
            info = {
              version: parsed.version,
              dependencies: {},
              peerDependencies: {},
            };
          }
        }
      } else if (trimmed.startsWith("version:") && current) {
        info.version = trimmed.split(":")[1].trim().replace(/['"]/g, "");
      } else if (trimmed.startsWith("dependencies:")) {
        parsePnpmDeps(lines, i, info.dependencies);
      } else if (trimmed.startsWith("peerDependencies:")) {
        parsePnpmDeps(lines, i, info.peerDependencies);
      }
    }

    save();
    return { version: 1, packages };
  } catch (error) {
    throw new Error(`Failed to parse pnpm lockfile: ${error.message}`);
  }
}

module.exports = {
  parseNpmLockfile,
  parseYarnLockfile,
  parsePnpmLockfile,
  getPackageVersions,
  getPackageDependencies,
  getPackagePeerDependencies,
  satisfiesRange,
  findBestMatch,
  extractPackageName,
};
