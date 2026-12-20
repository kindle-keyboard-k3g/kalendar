// Evaluate opaque text and placeholders against their computed background in Chromium.
// Input: DOM of the active PWA workspace or authentication screen.
// Output: minimum ratio and failures, collected by Verify-Pwa.py in report.json.
() => {
  const rgb = value => value.match(/[\d.]+/g)?.map(Number) || [];
  const linear = value => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const luminance = color => color.slice(0, 3).map(linear).reduce(
    (sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0
  );
  const blend = (foreground, background, opacity) => foreground.slice(0, 3).map(
    (value, index) => value * opacity + background[index] * (1 - opacity)
  );
  const backgroundOf = element => {
    if (!element) return [255, 255, 255];
    const color = rgb(getComputedStyle(element).backgroundColor);
    return color.length === 3 || color[3] === 1 ? color : blend(color, backgroundOf(element.parentElement), color[3] || 0);
  };
  const candidates = Array.from(document.querySelectorAll('body *')).filter(element => {
    if (!element.getClientRects().length || getComputedStyle(element).visibility !== 'visible') return false;
    if (element.closest(':disabled, [aria-disabled=true], svg, script, style')) return false;
    return Array.from(element.childNodes).some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()) ||
      element.matches('input[placeholder], textarea[placeholder]');
  });
  let minimum = 21;
  const failures = [];
  for (const element of candidates) {
    const placeholder = element.matches('input[placeholder], textarea[placeholder]') && !element.value;
    const style = getComputedStyle(element, placeholder ? '::placeholder' : null);
    const foreground = rgb(style.color);
    const background = backgroundOf(element);
    const visibleForeground = blend(foreground, background, (foreground[3] ?? 1) * Number(style.opacity));
    const values = [luminance(visibleForeground), luminance(background)].sort((a, b) => a - b);
    const ratio = (values[1] + 0.05) / (values[0] + 0.05);
    const large = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.67 && Number(style.fontWeight) >= 700);
    minimum = Math.min(minimum, ratio);
    if (ratio < (large ? 3 : 4.5)) failures.push({ tag: element.tagName, id: element.id, ratio: Number(ratio.toFixed(2)) });
  }
  return { minimum: Number(minimum.toFixed(2)), failures };
}
