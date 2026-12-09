export const apiPath = (path: string) => "/api" + path;
export const api = {
  async post<T>(path: string, body: unknown): Promise<T> {
    const response = await fetch(apiPath(path), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return await response.json() as T;
  },
  async get<T>(path: string): Promise<T> {
    return await (await fetch(apiPath(path))).json() as T;
  },
};
