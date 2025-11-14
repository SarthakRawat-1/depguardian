/**
 * DepGuardian - Dependency Conflict Analyzer and Resolver
 * Programmatic API for analyzing and resolving dependency conflicts
 */

const DependencyAnalyzer = require("./lib/analyzer");
const Visualizer = require("./lib/visualizer");
const ConflictResolver = require("./lib/resolver");
const lockfileParser = require("./lib/lockfile-parser");
const utils = require("./lib/utils");

/**
 * Analyze a project for dependency conflicts
 *
 * @param {string} projectPath - Path to project directory
 * @param {object} options - Analysis options
 * @returns {Promise<object>} Analysis results
 */
async function analyze(projectPath, options = {}) {
  const analyzer = new DependencyAnalyzer(projectPath, options);
  return await analyzer.analyze();
}

/**
 * Resolve conflicts in a project
 *
 * @param {string} projectPath - Path to project directory
 * @param {object} options - Resolution options
 * @returns {Promise<void>}
 */
async function resolve(projectPath, options = {}) {
  const analyzer = new DependencyAnalyzer(projectPath, options);
  const analysis = await analyzer.analyze();

  if (analysis.conflicts.length === 0) {
    return { resolved: 0, message: "No conflicts to resolve" };
  }

  const resolver = new ConflictResolver(analysis, options);
  await resolver.resolve();

  return { resolved: analysis.conflicts.length };
}

/**
 * Scan and visualize dependency tree
 *
 * @param {string} projectPath - Path to project directory
 * @param {object} options - Visualization options
 * @returns {Promise<void>}
 */
async function scan(projectPath, options = {}) {
  const analyzer = new DependencyAnalyzer(projectPath, options);
  const analysis = await analyzer.analyze();

  const visualizer = new Visualizer(analysis, options);
  await visualizer.render();

  return analysis;
}

/**
 * Load and parse configuration
 *
 * @param {string} projectPath - Path to project directory
 * @returns {Promise<object>} Configuration object
 */
async function loadConfig(projectPath) {
  return await utils.loadConfig(projectPath);
}

module.exports = {
  analyze,
  resolve,
  scan,
  loadConfig,
  DependencyAnalyzer,
  Visualizer,
  ConflictResolver,
  lockfileParser,
  utils,
};
