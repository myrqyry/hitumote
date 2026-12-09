const canvasContext2dStub = {
  beginPath() {},
  clearRect() {},
  closePath() {},
  createImageData(width: number, height: number) {
    return new ImageData(width, height);
  },
  drawImage() {},
  fill() {},
  fillRect() {},
  getImageData(x: number, y: number, width: number, height: number) {
    return new ImageData(width, height);
  },
  lineTo() {},
  measureText(text: string) {
    return { width: text.length * 8 };
  },
  moveTo() {},
  putImageData() {},
  restore() {},
  save() {},
  scale() {},
  stroke() {},
  translate() {},
  arc() {},
  set fillStyle(_value: string | CanvasGradient | CanvasPattern) {},
  set lineWidth(_value: number) {},
  set strokeStyle(_value: string | CanvasGradient | CanvasPattern) {},
} as unknown as CanvasRenderingContext2D;

Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
  configurable: true,
  value(contextId: string) {
    if (contextId === '2d') {
      return canvasContext2dStub;
    }

    return null;
  },
});
