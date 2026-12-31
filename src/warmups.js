// A short warm-up and stretch per muscle, written for the gym in use (cables,
// dumbbells, Smith, bench, mat). Shown in the muscle sheet, in the ⓘ sheet of
// a muscle's first exercise in a workout, and on the finish card (stretches).
export const MOVES = {
  Quads: { warm: ['Bodyweight squats × 10', 'Leg swings, front to back × 10 each'], stretch: ['Standing quad stretch: heel to glute, knees together, 30 s each', 'Half-kneeling hip flexor stretch: tuck the hips under, 30 s each'] },
  Hamstrings: { warm: ['Hip hinges with no weight × 10', 'Leg swings, front to back × 10 each'], stretch: ['Heel on a bench, flat back, lean forward from the hips, 30 s each'] },
  Glutes: { warm: ['Glute bridges × 12, 1 s squeeze at the top'], stretch: ['Figure four: on your back, ankle over knee, pull the thigh in, 30 s each'] },
  Chest: { warm: ['Arm circles × 10 each way', 'Incline push-ups on a bench × 10'], stretch: ['Forearm on a door frame, turn the chest away, 30 s each'] },
  Back: { warm: ['Cat-cow × 8', 'Very light pulldowns or rows × 12'], stretch: ['Hold a rack or post, sit the hips back until the lats pull, 30 s each', 'Child\'s pose, 30 s'] },
  Shoulders: { warm: ['Arm circles × 10 each way', 'Light face pulls × 15'], stretch: ['Arm across the chest, shoulder down, 30 s each'] },
  Biceps: { warm: ['Very light curls × 15'], stretch: ['Hand flat on a wall behind you, thumb up, turn away, 30 s each'] },
  Triceps: { warm: ['Very light pushdowns × 15'], stretch: ['Hand behind the head, other hand draws the elbow back, 30 s each'] },
  Forearms: { warm: ['Wrist circles × 10 each way'], stretch: ['Arm straight, pull the fingers back, palm up then palm down, 20 s each'] },
  Core: { warm: ['Dead bugs × 6 each side'], stretch: ['Lie face down, press up on the forearms, hips on the floor, 30 s'] },
}
export const warmupFor = m => MOVES[m]?.warm || []
export const stretchFor = m => MOVES[m]?.stretch || []
