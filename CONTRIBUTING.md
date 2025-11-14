# Contributing to DepGuardian

Thank you for your interest in contributing to DepGuardian! This document provides guidelines and instructions for contributing.

## Getting Started

1. Fork the repository
2. Clone your fork: `git clone https://github.com/SarthakRawat-1/depguardian.git`
3. Install dependencies: `npm install`
4. Create a branch: `git checkout -b feature/your-feature-name`

## Development

### Project Structure

```
depguardian/
├── bin/
│   └── cli.js              # CLI entry point and command definitions
├── lib/
│   ├── analyzer.js         # Core analysis engine (conflict detection, parent tracing)
│   ├── visualizer.js       # Output formatting (terminal, JSON, HTML)
│   ├── resolver.js         # Conflict resolution logic (interactive, auto, simulate)
│   ├── lockfile-parser.js  # Lockfile parsers (npm, yarn, pnpm)
│   └── utils.js            # Shared utilities (config, file operations)
├── test/
│   ├── depguardian.test.js    # Main test suite
│   ├── run-tests.js        # Test runner
│   └── fixtures/           # Test fixtures with real lockfiles
├── index.js                # Programmatic API exports
└── package.json
```

### Running Tests

```bash
npm test
```

### Testing Locally

Link the package locally to test CLI commands:

```bash
npm link
depguardian scan /path/to/test/project
```

## Code Style

- Use 2 spaces for indentation
- Use semicolons
- Use meaningful variable names
- Add comments for complex logic
- Follow existing code patterns
- Prefer `async/await` over promises
- Use `const` and `let`, avoid `var`
- Handle errors gracefully with try-catch
- Add JSDoc comments for public APIs

## Adding Features

1. **Discuss First**: Open an issue to discuss major changes
2. **Write Tests**: Add tests for new functionality
3. **Update Docs**: Update README.md if adding user-facing features
4. **Keep It Simple**: Maintain the lightweight philosophy

## Testing Guidelines

- Test all three lockfile formats (npm, yarn, pnpm)
- Test edge cases (missing files, malformed JSON, circular dependencies, etc.)
- Test all severity levels (high, medium, low)
- Test configuration file loading and merging
- Test both version conflicts and peer dependency conflicts
- Use real lockfiles in test fixtures for accurate testing
- Verify npm registry query fallbacks work correctly

## Pull Request Process

1. Update documentation for any user-facing changes
2. Add tests for new functionality
3. Ensure all tests pass: `npm test`
4. Submit PR with clear description of changes

## Commit Messages

Use clear, descriptive commit messages:

- `feat: add monorepo scanning support`
- `fix: handle scoped packages in yarn.lock`
- `docs: update installation instructions`
- `test: add tests for config merging`

## Bug Reports

When reporting bugs, include:

- DepGuardian version
- Node.js version
- Package manager (npm/yarn) and version
- Steps to reproduce
- Expected vs actual behavior

## Feature Requests

For feature requests, describe:

- The problem you're trying to solve
- Your proposed solution
- Alternative solutions considered
- Impact on existing functionality

## Questions?

Open an issue with the "question" label or start a discussion.

## License

By contributing, you agree that your contributions will be licensed under the MIT License.
