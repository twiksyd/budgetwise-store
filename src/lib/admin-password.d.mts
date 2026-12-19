export declare const MIN_PASSWORD_LENGTH: number;
export declare const MAX_PASSWORD_LENGTH: number;
export declare function validateNewPassword(password: string, confirmation: string): string | null;
export declare function passwordChangeErrorMessage(error: unknown): string;
