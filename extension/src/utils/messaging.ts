import { browser } from 'wxt/browser';
import type { BackgroundActionResponse, BackgroundRequest } from '../types';

export async function sendBackgroundMessage(
  request: BackgroundRequest
): Promise<BackgroundActionResponse> {
  return (await browser.runtime.sendMessage(request)) as BackgroundActionResponse;
}
