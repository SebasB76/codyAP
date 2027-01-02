import { createThreadDialog } from "../chat/threadOverlayRetention";

export const bringTeammateDialog = createThreadDialog("bring-teammate:dialog-thread");
export const openBringTeammateDialog = bringTeammateDialog.open;
