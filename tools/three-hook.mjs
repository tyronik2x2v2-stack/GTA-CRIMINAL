// Для проверок в node: в браузере 'three' берётся из importmap (www/index.html), здесь — тот же файл из www/lib
export async function resolve(specifier, context, next) {
  if (specifier === 'three') return next(new URL('../www/lib/three.module.min.js', import.meta.url).href, context);
  return next(specifier, context);
}
