describe("Thruput provider discovery", () => {
  it("announces on injection and responds to later Thruput discovery requests", () => {
    const announce = jest.fn();
    window.addEventListener("thruput:announceProvider", announce);
    try {
      jest.isolateModules(() => {
        require("../../../public/thruputInpage");
      });
      expect(announce).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenLastCalledWith(
        expect.objectContaining({
          detail: expect.objectContaining({
            info: expect.objectContaining({ name: "Freighter Thruput" }),
            request: expect.any(Function),
          }),
        }),
      );
      window.dispatchEvent(new CustomEvent("thruput:requestProvider"));
      expect(announce).toHaveBeenCalledTimes(2);
      expect(announce.mock.calls[1][0].detail).toBe(
        announce.mock.calls[0][0].detail,
      );
    } finally {
      window.removeEventListener("thruput:announceProvider", announce);
    }
  });
});
