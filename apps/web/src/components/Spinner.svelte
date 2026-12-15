<script lang="ts">
    // Decorative: the text beside it says what is happening.
</script>

<span class="spinner" aria-hidden="true"></span>

<style>
    .spinner {
        width: 1rem;
        height: 1rem;
        border: 2px solid currentColor;
        border-right-color: transparent;
        border-radius: 50%;
        animation: turn 0.9s linear infinite;
    }
    @keyframes turn {
        to {
            transform: rotate(1turn);
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .spinner {
            animation-duration: 4s;
        }
    }
</style>
