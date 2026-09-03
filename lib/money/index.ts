/**
 * The money engine.
 *
 * No other part of the app is allowed to do rupee arithmetic. If you find
 * yourself multiplying or dividing an amount outside `lib/money/`, that
 * calculation belongs in here, with a test.
 */
export * from "./paise";
export * from "./split";
export * from "./presence";
export * from "./pricing";
export * from "./settle";
