const chalk = require("chalk");
const Table = require("cli-table3");
const boxen = require("boxen");
const fs = require("fs").promises;

class Visualizer {
  constructor(analysis, options = {}) {
    this.analysis = analysis;
    this.options = options;
  }

  getSeverityColor(severity) {
    const colors = {
      high: chalk.red,
      medium: chalk.yellow,
      low: chalk.gray,
    };
    return colors[severity] || chalk.white;
  }

  formatSuggestion(conflict) {
    if (!conflict.suggestion) {
      return "Manual review needed";
    }

    // Handle peer dependency suggestions
    if (conflict.type === "peer") {
      const action = conflict.suggestion.action;
      const pkg = conflict.suggestion.package || conflict.peerPackage;
      const version = conflict.suggestion.version;
      return `${action}: ${pkg}@${version}`;
    }

    // Handle version conflict suggestions
    if (conflict.suggestion.reason) {
      return conflict.suggestion.reason;
    }

    // Fallback to simple action: version format
    if (conflict.suggestion.version) {
      return `${conflict.suggestion.action}: ${conflict.suggestion.version}`;
    }

    return "Manual review needed";
  }

  async render() {
    const format = this.options.format || "terminal";

    switch (format) {
      case "terminal":
        this.renderTerminal();
        break;
      case "json":
        await this.renderJson();
        break;
      case "html":
        await this.renderHtml();
        break;
      default:
        throw new Error(`Unknown format: ${format}`);
    }
  }

  renderTerminal() {
    this.renderSummary();
    this.renderDependencyTree();

    if (this.analysis.conflicts.length > 0) {
      this.renderConflicts();
    }
  }

  renderSummary() {
    const { stats } = this.analysis;

    const summaryText = [
      `${chalk.bold("Project:")} ${
        this.analysis.packageJson.name || "Unknown"
      }`,
      `${chalk.bold("Manager:")} ${this.analysis.manager}`,
      `${chalk.bold("Total Packages:")} ${stats.totalPackages}`,
      `${chalk.bold("Conflicts:")} ${stats.totalConflicts}`,
      `  ${chalk.red("High:")} ${stats.severity.high}`,
      `  ${chalk.yellow("Medium:")} ${stats.severity.medium}`,
      `  ${chalk.gray("Low:")} ${stats.severity.low}`,
    ].join("\n");

    console.log(
      boxen(summaryText, {
        padding: 1,
        margin: 1,
        borderStyle: "round",
        borderColor: stats.totalConflicts > 0 ? "yellow" : "green",
      })
    );
  }

  renderDependencyTree() {
    if (this.options.verbose) {
      console.log(chalk.bold.blue("\n📦 Dependency Tree\n"));

      const tree = this.analysis.tree;

      console.log(chalk.bold("Dependencies:"));
      this.printTree(tree.dependencies, "");

      if (Object.keys(tree.devDependencies).length > 0) {
        console.log(chalk.bold("\nDev Dependencies:"));
        this.printTree(tree.devDependencies, "");
      }
    }
  }

  printTree(deps, prefix) {
    const entries = Object.entries(deps);

    entries.forEach(([name, info], index) => {
      const isLastEntry = index === entries.length - 1;
      const connector = isLastEntry ? "└─" : "├─";
      const extension = isLastEntry ? "  " : "│ ";

      const versionStr =
        info.installed.length > 0
          ? chalk.green(info.installed.join(", "))
          : chalk.red("not installed");

      console.log(
        `${prefix}${connector} ${chalk.cyan(name)} ${versionStr} ${chalk.gray(
          `(${info.requested})`
        )}`
      );

      // Show first level transitive dependencies in verbose mode
      if (
        info.transitive &&
        info.transitive.length > 0 &&
        this.options.verbose
      ) {
        info.transitive.slice(0, 3).forEach((trans, i) => {
          const isLast = i === Math.min(2, info.transitive.length - 1);
          const subConnector = isLast ? "└─" : "├─";
          console.log(
            `${prefix}${extension}  ${subConnector} ${chalk.gray(trans)}`
          );
        });

        if (info.transitive.length > 3) {
          console.log(
            `${prefix}${extension}     ${chalk.gray(
              `... and ${info.transitive.length - 3} more`
            )}`
          );
        }
      }
    });
  }

  renderConflicts() {
    console.log(chalk.bold.red("\n⚠️  Conflicts Detected\n"));

    const terminalWidth = process.stdout.columns || 120;

    if (terminalWidth >= 80) {
      const colWidths = [
        10, // Severity
        Math.floor(terminalWidth * 0.2), // Package
        Math.floor(terminalWidth * 0.35), // Issue
        Math.floor(terminalWidth * 0.3), // Suggestion
      ];

      const table = new Table({
        head: [
          chalk.bold("Severity"),
          chalk.bold("Package"),
          chalk.bold("Issue"),
          chalk.bold("Suggestion"),
        ],
        style: {
          head: ["cyan"],
          border: ["gray"],
        },
        wordWrap: true,
        colWidths,
        wrapOnWordBoundary: true,
      });

      this.analysis.conflicts.forEach((conflict) => {
        const severityColor = this.getSeverityColor(conflict.severity);
        const suggestion = this.formatSuggestion(conflict);

        table.push([
          severityColor(conflict.severity.toUpperCase()),
          chalk.cyan(conflict.package),
          conflict.description,
          chalk.green(suggestion),
        ]);
      });

      console.log(table.toString());
    } else {
      this.analysis.conflicts.forEach((conflict) => {
        const severityColor = this.getSeverityColor(conflict.severity);
        const suggestion = this.formatSuggestion(conflict);

        const cardText = [
          `${chalk.bold("PACKAGE:")} ${chalk.cyan(conflict.package)}`,
          `${chalk.bold("SEVERITY:")} ${severityColor(
            conflict.severity.toUpperCase()
          )}`,
          `${chalk.bold("ISSUE:")} ${conflict.description}`,
          `${chalk.bold("SUGGESTION:")} ${chalk.green(suggestion)}`,
        ].join("\n");

        console.log(
          boxen(cardText, {
            padding: 1,
            margin: 1,
            borderStyle: "round",
            borderColor: "yellow",
          })
        );
      });
    }
  }

  async renderJson() {
    const output = {
      project: {
        name: this.analysis.packageJson.name,
        version: this.analysis.packageJson.version,
        path: this.analysis.projectPath,
      },
      stats: this.analysis.stats,
      conflicts: this.analysis.conflicts,
      tree: this.simplifyTree(this.analysis.tree),
    };

    const json = JSON.stringify(output, null, 2);

    if (this.options.output) {
      await fs.writeFile(this.options.output, json);
      console.log(
        chalk.green(`\n✅ JSON report saved to ${this.options.output}\n`)
      );
    } else {
      console.log(json);
    }
  }

  async renderHtml() {
    const html = this.generateHtml();

    if (this.options.output) {
      await fs.writeFile(this.options.output, html);
      console.log(
        chalk.green(`\n✅ HTML report saved to ${this.options.output}\n`)
      );
    } else {
      console.log(html);
    }
  }

  generateHtml() {
    const conflicts = this.analysis.conflicts;
    const stats = this.analysis.stats;

    const conflictRows = conflicts
      .map(
        (c) => `
      <tr class="severity-${c.severity}">
        <td><span class="badge badge-${c.severity}">${c.severity}</span></td>
        <td>${c.type}</td>
        <td><code>${c.package}</code></td>
        <td>${c.description}</td>
        <td>${this.formatSuggestion(c)}</td>
      </tr>
    `
      )
      .join("");

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>DepGuardian Report - ${this.analysis.packageJson.name}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding: 2rem; background: #f5f5f5; }
    .container { max-width: 1200px; margin: 0 auto; background: white; padding: 2rem; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
    h1 { color: #333; margin-bottom: 1rem; }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin: 2rem 0; }
    .stat-card { padding: 1rem; background: #f8f9fa; border-radius: 4px; border-left: 4px solid #007bff; }
    .stat-value { font-size: 2rem; font-weight: bold; color: #333; }
    .stat-label { color: #666; font-size: 0.875rem; text-transform: uppercase; }
    table { width: 100%; border-collapse: collapse; margin-top: 2rem; }
    th, td { padding: 0.75rem; text-align: left; border-bottom: 1px solid #ddd; }
    th { background: #f8f9fa; font-weight: 600; }
    .badge { padding: 0.25rem 0.5rem; border-radius: 4px; font-size: 0.75rem; font-weight: bold; text-transform: uppercase; }
    .badge-high { background: #dc3545; color: white; }
    .badge-medium { background: #ffc107; color: #333; }
    .badge-low { background: #6c757d; color: white; }
    .severity-high { background: #fff5f5; }
    .severity-medium { background: #fffbf0; }
    code { background: #f4f4f4; padding: 0.2rem 0.4rem; border-radius: 3px; font-family: 'Courier New', monospace; }
    .tree { margin-top: 2rem; }
    .tree-item { margin-left: 1.5rem; padding: 0.25rem 0; font-family: monospace; }
  </style>
</head>
<body>
  <div class="container">
    <h1>🛡️ DepGuardian Dependency Report</h1>
    <p><strong>Project:</strong> ${
      this.analysis.packageJson.name || "Unknown"
    }</p>
    <p><strong>Manager:</strong> ${this.analysis.manager}</p>
    
    <div class="stats">
      <div class="stat-card">
        <div class="stat-value">${stats.totalPackages}</div>
        <div class="stat-label">Total Packages</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${stats.totalConflicts}</div>
        <div class="stat-label">Total Conflicts</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${stats.severity.high}</div>
        <div class="stat-label">High Severity</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${stats.severity.medium}</div>
        <div class="stat-label">Medium Severity</div>
      </div>
    </div>

    <h2>Conflicts</h2>
    ${
      conflicts.length > 0
        ? `
      <table>
        <thead>
          <tr>
            <th>Severity</th>
            <th>Type</th>
            <th>Package</th>
            <th>Issue</th>
            <th>Suggestion</th>
          </tr>
        </thead>
        <tbody>
          ${conflictRows}
        </tbody>
      </table>
    `
        : "<p>No conflicts detected! ✅</p>"
    }
  </div>
</body>
</html>`;
  }

  simplifyTree(tree) {
    const simplify = (deps) => {
      const result = {};
      for (const [name, info] of Object.entries(deps)) {
        result[name] = {
          requested: info.requested,
          installed: info.installed,
        };
      }
      return result;
    };

    return {
      dependencies: simplify(tree.dependencies),
      devDependencies: simplify(tree.devDependencies),
    };
  }

  renderGraph() {
    const maxDepth = parseInt(this.options.depth) || 3;
    const focusPackage = this.options.package;
    const conflictsOnly = this.options.conflictsOnly;

    // Get packages involved in conflicts
    const conflictPackages = new Set();
    if (conflictsOnly) {
      this.analysis.conflicts.forEach((c) => {
        conflictPackages.add(c.package);
      });
    }

    this.renderGraphTerminal(maxDepth, focusPackage, conflictPackages);
  }

  renderGraphTerminal(maxDepth, focusPackage, conflictPackages) {
    console.log(
      chalk.bold.cyan(`\n📦 ${this.analysis.packageJson.name || "Project"}\n`)
    );

    const renderDeps = (deps, prefix = "", depth = 0) => {
      if (depth >= maxDepth) return;

      const entries = Object.entries(deps);
      entries.forEach(([name, info], index) => {
        if (focusPackage && name !== focusPackage && depth === 0) {
          return;
        }

        if (conflictPackages.size > 0 && !conflictPackages.has(name)) {
          return;
        }

        const isLast = index === entries.length - 1;
        const connector = isLast ? "└─" : "├─";
        const extension = isLast ? "  " : "│ ";

        const hasConflict = this.analysis.conflicts.some(
          (c) => c.package === name
        );

        const nameColor = hasConflict ? chalk.red : chalk.cyan;
        const versionStr =
          info.installed.length > 0
            ? chalk.green(info.installed.join(", "))
            : chalk.gray("not installed");

        console.log(
          `${prefix}${connector} ${nameColor(name)} ${versionStr} ${chalk.gray(
            `(${info.requested})`
          )}`
        );

        if (
          info.transitive &&
          info.transitive.length > 0 &&
          depth < maxDepth - 1
        ) {
          const transitiveDeps = {};
          info.transitive.slice(0, 5).forEach((t) => {
            transitiveDeps[t] = {
              requested: "*",
              installed: [],
              transitive: [],
            };
          });

          renderDeps(transitiveDeps, prefix + extension, depth + 1);

          if (info.transitive.length > 5) {
            console.log(
              `${prefix}${extension}  ${chalk.gray(
                `... and ${info.transitive.length - 5} more`
              )}`
            );
          }
        }
      });
    };

    console.log(chalk.bold("Dependencies:"));
    renderDeps(this.analysis.tree.dependencies);

    if (Object.keys(this.analysis.tree.devDependencies).length > 0) {
      console.log(chalk.bold("\nDev Dependencies:"));
      renderDeps(this.analysis.tree.devDependencies);
    }

    console.log(chalk.bold("\n\nLegend:"));
    console.log(`  ${chalk.red("Red")} - Has conflicts`);
    console.log(`  ${chalk.cyan("Cyan")} - No conflicts`);
    console.log(`  ${chalk.green("Green")} - Installed version`);
    console.log(`  ${chalk.gray("Gray")} - Requested range\n`);
  }
}

module.exports = Visualizer;
