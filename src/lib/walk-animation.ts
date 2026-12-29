import { PlayerAnimation, type PlayerObject } from "skinview3d";

/**
 * Natural walking animation tuned for Minecraft skins (including short skirts / hotpants):
 * - Moderate leg stride (±0.34 rad) avoids jarring V-notches at the hip joint.
 * - Dynamic hip tuck (+0.42 units at peak swing) keeps the upper leg seamlessly joined
 *   under the torso from front, side, and 3/4 views so legs never look detached while walking.
 */
export class NaturalWalkAnimation extends PlayerAnimation {
  headBobbing = true;

  protected animate(player: PlayerObject): void {
    const t = this.progress * 7.2;
    const s = Math.sin(t);
    const hipTuck = Math.abs(s) * 0.42;

    // Legs: smooth stride + hip tuck so side/front views never show a detached hip gap.
    player.skin.leftLeg.rotation.x = s * 0.34;
    player.skin.rightLeg.rotation.x = -s * 0.34;
    player.skin.leftLeg.position.y = -12 + hipTuck;
    player.skin.rightLeg.position.y = -12 + hipTuck;

    // Arms: opposite phase with gentle sway.
    player.skin.leftArm.rotation.x = -s * 0.38;
    player.skin.rightArm.rotation.x = s * 0.38;
    const basicArmRotationZ = Math.PI * 0.02;
    player.skin.leftArm.rotation.z = Math.cos(t) * 0.025 + basicArmRotationZ;
    player.skin.rightArm.rotation.z = -Math.cos(t) * 0.025 - basicArmRotationZ;

    if (this.headBobbing) {
      player.skin.head.rotation.y = Math.sin(t / 4) * 0.14;
      player.skin.head.rotation.x = Math.sin(t / 5) * 0.06;
    }
  }
}

/** Restore exact neutral standing pose (rotations + hip Y) for pixel-accurate 3D editing. */
export function resetPlayerPose(player: PlayerObject): void {
  const skin = player.skin;
  skin.head.rotation.set(0, 0, 0);
  skin.body.rotation.set(0, 0, 0);
  skin.rightArm.rotation.set(0, 0, 0);
  skin.leftArm.rotation.set(0, 0, 0);
  skin.rightLeg.rotation.set(0, 0, 0);
  skin.leftLeg.rotation.set(0, 0, 0);
  skin.rightLeg.position.y = -12;
  skin.leftLeg.position.y = -12;
}
