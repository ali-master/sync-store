# tsconfig

> Shared [TypeScript config](https://www.typescriptlang.org/docs/handbook/tsconfig-json.html) for my projects

## Install

```sh
bun add --dev @usex/sync-store-tsconfig
```

*This config requires TypeScript 4.7 or later.*

## Usage

`tsconfig.json`

```json
{
	"extends": "@usex/sync-store-tsconfig",
	"compilerOptions": {
		"outDir": "dist"
	}
}
```

When you are targeting a newer runtime, check the relevant ECMAScript version and add it as `target`:

```json
{
	"extends": "@usex/sync-store-tsconfig",
	"compilerOptions": {
		"outDir": "dist",
		"target": "ES2021"
	}
}
```
