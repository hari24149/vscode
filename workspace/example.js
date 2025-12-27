function bubbleSort(arr) {
  let n = arr.length;

  for (let i = 0; i < n - 1; i++) {
    // Flag to check if swapping happened
    let swapped = false;

    for (let j = 0; j < n - i - 1; j++) {
      if (arr[j] > arr[j + 1]) {
        // Swap
        let temp = arr[j];
        arr[j] = arr[j + 1];
        arr[j + 1] = temp;
        swapped = true;
      }
    }

    // If no swaps, array is already sorted
    if (!swapped) break;
  }

  return arr;
}

// Example usage
let numbers = [64, 34, 25, 12, 22, 11, 90 ,100000000,22222222222,4444444444444,5,66666666666666666];
console.log(bubbleSort(numbers));

